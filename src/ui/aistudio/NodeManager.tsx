"use client";

import { useCallback, useState } from "react";
import { api, type StudioStatus } from "./api";
import { usePolling } from "./usePolling";

type NodeRow = StudioStatus["nodes"][number];

export function NodeManager({ initial }: { initial: NodeRow[] }) {
  const [nodes, setNodes] = useState(initial);
  const [name, setName] = useState("PC con GPU");
  const [token, setToken] = useState<{ name: string; value: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const refresh = useCallback(async () => {
    setNodes((await api<{ status: StudioStatus }>("/api/ai-studio/status")).status.nodes);
  }, []);
  usePolling(refresh, 5000);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await api<{ node: NodeRow; token: string }>("/api/ai-studio/nodes", { method: "POST", body: JSON.stringify({ name }) });
      setToken({ name: res.node.name, value: res.token });
      setCopied(false);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo crear el nodo.");
    }
  }

  async function revoke(n: NodeRow) {
    if (!window.confirm(`Revocar «${n.name}»? El nodo dejará de poder conectarse y habrá que crear otro token.`)) return;
    try {
      await api(`/api/ai-studio/nodes/${n.id}`, { method: "DELETE" });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo revocar.");
    }
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,28rem)]">
      <section aria-labelledby="nodes-title">
        <h2 id="nodes-title" className="display t-l !text-[1.3rem]">
          Nodos
        </h2>
        {nodes.length === 0 ? (
          <p className="panel mono muted mt-3 p-5">No hay nodos. Crea uno y copia su token en el PC con GPU.</p>
        ) : (
          <ul className="mt-3 grid gap-2">
            {nodes.map((n) => (
              <li key={n.id} className="panel flex flex-wrap items-center justify-between gap-3 p-3">
                <div>
                  <p>
                    <span aria-hidden="true" className={`mr-2 inline-block h-2 w-2 rounded-full ${n.online ? "bg-[var(--accent)]" : "bg-[#ffb020]"}`} />
                    {n.name} <span className="mono muted">· {n.tokenPrefix}…</span>
                  </p>
                  <p className="mono muted text-[0.78rem]">
                    {n.online ? "Conectado" : n.lastSeenAt ? `Desconectado · visto ${new Date(n.lastSeenAt).toLocaleString("es-CO")}` : "Nunca se ha conectado"}
                    {n.status?.gpu && ` · ${n.status.gpu.name} · ${(n.status.gpu.vramTotalMb / 1024).toFixed(0)} GB`}
                    {n.status && ` · v${n.status.version}`}
                  </p>
                  {n.status && (
                    <ul className="mono muted mt-1 flex flex-wrap gap-x-4 text-[0.78rem]">
                      {n.status.providers.map((p) => (
                        <li key={p.id} title={p.reason}>
                          {p.available ? "●" : "○"} {p.id}
                          {!p.available && p.reason ? ` (${p.reason})` : ""}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <button type="button" className="btn" onClick={() => revoke(n)}>
                  Revocar
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="new-node" className="panel grid content-start gap-3 p-4">
        <h2 id="new-node" className="display t-l !text-[1.3rem]">
          Conectar un nodo
        </h2>
        <p className="muted text-[0.85rem]">
          El PC con GPU se conecta hacia este servidor (no hace falta abrir puertos en tu casa). Se autentica con un token que solo se muestra una vez.
        </p>
        <form onSubmit={create} className="flex gap-2">
          <label htmlFor="node-name" className="sr-only">
            Nombre del nodo
          </label>
          <input id="node-name" className="input min-w-0 flex-1" value={name} onChange={(e) => setName(e.target.value)} minLength={2} maxLength={60} required />
          <button type="submit" className="btn btn-accent">
            Crear token
          </button>
        </form>
        {error && <p role="alert" className="mono text-[#ff8a8a]">{error}</p>}
        {token && (
          <div role="status" className="grid gap-2 border border-accent p-3">
            <p className="mono text-accent-ink">Token de «{token.name}» — cópialo ahora, no se vuelve a mostrar</p>
            <code className="mono break-all bg-[var(--panel-2)] p-2 text-[0.8rem] normal-case select-all">{token.value}</code>
            <button
              type="button"
              className="btn justify-self-start"
              onClick={() => navigator.clipboard.writeText(token.value).then(() => setCopied(true))}
            >
              {copied ? "Copiado" : "Copiar token"}
            </button>
            <p className="mono muted text-[0.78rem] normal-case">
              En el PC: <code>STEREOFACE_URL=https://stereoface.online</code> y <code>STEREOFACE_NODE_TOKEN=…</code> en <code>ai-studio/node/.env</code> (ver docs/ai-studio/nodo.md).
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
