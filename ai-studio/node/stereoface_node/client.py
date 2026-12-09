from __future__ import annotations

import hashlib
from pathlib import Path
from typing import Optional

import httpx

from .contracts import ClaimedJob


class ServerUnreachable(Exception):
    """Sin red o el servidor no responde: los trabajos siguen en cola en el servidor."""


class AuthError(Exception):
    """El token no es válido o fue revocado."""


class ServerRejected(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(f"{status}: {message}")
        self.status = status


class ServerClient:
    """Cliente HTTPS hacia StereoFace. El nodo SOLO inicia conexiones salientes; el servidor nunca lo llama."""

    def __init__(self, base_url: str, token: str, timeout: float = 60.0, transport: Optional[httpx.BaseTransport] = None):
        self.base = base_url.rstrip("/") + "/api/ai-studio/node"
        self.http = httpx.Client(
            timeout=timeout,
            headers={"authorization": f"Bearer {token}", "user-agent": "stereoface-node"},
            transport=transport,
            follow_redirects=False,
        )

    def close(self) -> None:
        self.http.close()

    def _request(self, method: str, path: str, **kw) -> httpx.Response:
        try:
            res = self.http.request(method, self.base + path, **kw)
        except httpx.HTTPError as e:
            raise ServerUnreachable(str(e)) from e
        if res.status_code == 401:
            raise AuthError("Token de nodo no válido o revocado.")
        if res.status_code >= 500:
            raise ServerUnreachable(f"El servidor respondió {res.status_code}")
        if res.status_code >= 400:
            try:
                msg = res.json().get("error", res.text[:200])
            except Exception:
                msg = res.text[:200]
            raise ServerRejected(res.status_code, msg)
        return res

    def heartbeat(self, status: dict) -> list[str]:
        res = self._request("POST", "/heartbeat", json=status)
        return list(res.json().get("cancel", []))

    def claim(self, providers: list[str], loaded: Optional[str]) -> Optional[ClaimedJob]:
        res = self._request("POST", "/claim", json={"providers": providers, "loadedProvider": loaded})
        if res.status_code == 204:
            return None
        return ClaimedJob.model_validate(res.json()["job"])

    def progress(self, job_id: str, pct: int, message: str) -> bool:
        """Devuelve True si hay que cancelar."""
        try:
            res = self._request("POST", f"/jobs/{job_id}/progress", json={"progress": max(0, min(100, pct)), "message": message[:200]})
        except ServerRejected as e:
            if e.status == 403:  # el servidor ya no considera suyo este trabajo
                return True
            raise
        return bool(res.json().get("cancel"))

    def upload(self, job_id: str, path: Path, variant: int, fmt: str, seed: Optional[int], lufs: Optional[float],
               true_peak_db: Optional[float], duration: Optional[float]) -> str:
        q: dict[str, object] = {"variant": variant, "format": fmt}
        if seed is not None:
            q["seed"] = seed
        if lufs is not None:
            q["lufs"] = round(lufs, 2)
        if true_peak_db is not None:
            q["truePeakDb"] = round(true_peak_db, 2)
        if fmt == "mp3" and duration:
            q["durationSec"] = round(duration, 3)
        data = path.read_bytes()
        res = self._request("PUT", f"/jobs/{job_id}/assets", params=q, content=data, headers={"content-type": "application/octet-stream"})
        return res.json()["id"]

    def complete(self, job_id: str, metrics: dict) -> None:
        self._request("POST", f"/jobs/{job_id}/complete", json={"metrics": metrics})

    def fail(self, job_id: str, error: str, retryable: bool, cancelled: bool = False) -> None:
        self._request("POST", f"/jobs/{job_id}/fail", json={"error": error[:1900] or "Error desconocido", "retryable": retryable, "cancelled": cancelled})

    def download_reference(self, asset_id: str, dest: Path, expected_sha256: Optional[str]) -> None:
        res = self._request("GET", f"/assets/{asset_id}")
        if expected_sha256 and hashlib.sha256(res.content).hexdigest() != expected_sha256:
            raise ServerRejected(0, "La muestra descargada no coincide con su huella (sha256).")
        dest.write_bytes(res.content)
