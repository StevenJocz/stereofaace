"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useState, useSyncExternalStore } from "react";
import { RadioHeaderButton } from "@/ui/radio/RadioHeaderButton";
import { SpacesMenu } from "@/ui/SpacesMenu";

const NAV = [
  { href: "/", label: "Inicio" },
  { href: "/noticias", label: "Noticias" },
  { href: "/lanzamientos", label: "Lanzamientos" },
  { href: "/artistas", label: "Artistas" },
  { href: "/programas", label: "Programas" },
  { href: "/salas", label: "Salas" },
  { href: "/agenda", label: "Eventos" },
  { href: "/noticias?categoria=cultura", label: "Cultura" },
];

/** Enlaces de la barra principal; se marca el de la sección en la que está la persona. */
function NavLinks({ path }: { path: string | null }) {
  return NAV.map((n) => {
    const active = path !== null && (n.href === "/" ? path === "/" : path === n.href || path.startsWith(`${n.href}/`));
    return (
      <Link
        key={n.href}
        href={n.href}
        aria-current={active ? "page" : undefined}
        className={`mono rounded-full border px-1.5 py-2 transition-colors min-[1440px]:px-4 ${
          active ? "border-accent-ink text-accent-ink" : "border-transparent hover:border-line hover:text-accent-ink"
        }`}
      >
        {n.label}
      </Link>
    );
  });
}

function ActiveNavLinks() {
  return <NavLinks path={usePathname()} />;
}

export function Mark({ size = 34, className = "" }: { size?: number; className?: string }) {
  return (
    <Image
      src="/brand/stereoface-logo.png"
      width={size}
      height={size}
      sizes={`${size}px`}
      className={`shrink-0 rounded-full ${className}`}
      alt=""
      aria-hidden="true"
    />
  );
}

function subscribeTheme(cb: () => void) {
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => mo.disconnect();
}
const getTheme = () => (document.documentElement.dataset.theme === "light" ? "light" : "dark");

export function Header() {
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(false);
  const theme = useSyncExternalStore<"dark" | "light">(subscribeTheme, getTheme, () => "dark");

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // La barra se oculta al bajar y reaparece al subir (no se oculta con el menú abierto).
  useEffect(() => {
    let last = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      setHidden(y > last && y > 240);
      last = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("sf-theme", next);
    } catch {
      /* almacenamiento no disponible: el tema solo dura la sesión */
    }
  }

  return (
    <>
      <header
        // Con el menú abierto la cabecera va encima de él: si no, el botón «Cerrar» queda tapado.
        data-menu-open={open || undefined}
        className="sticky top-0 z-40 data-menu-open:z-[60] border-b border-line bg-bg/85 backdrop-blur-md transition-transform duration-500 ease-[cubic-bezier(.2,.8,.2,1)]"
        style={{ transform: hidden && !open ? "translateY(-100%)" : "none" }}
      >
        <div className="wrap grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3 xl:grid-cols-[1fr_auto_1fr]">
          {/* En teléfono todo se achica en escalera (logo, título, botones); bajo 360 px solo queda el logo. */}
          <Link href="/" className="flex min-w-0 items-center gap-2.5 sm:gap-3" aria-label="StereoFace, inicio">
            <Mark className="max-sm:!size-[1.9rem]" />
            <span className="display-wide whitespace-nowrap text-[clamp(0.75rem,3.6vw,1.05rem)] max-[359px]:sr-only sm:text-[1.3rem]">
              Stereo<span className="text-accent-ink">Face</span>
            </span>
          </Link>

          <nav aria-label="Principal" className="hidden items-center gap-0.5 xl:flex min-[1440px]:gap-1">
            {/* La ruta no se conoce al preparar las páginas dinámicas: mientras llega, ningún enlace va marcado. */}
            <Suspense fallback={<NavLinks path={null} />}>
              <ActiveNavLinks />
            </Suspense>
          </nav>

          <div className="flex items-center justify-end gap-1.5 sm:gap-2">
            <SpacesMenu />
            <RadioHeaderButton />
            <button
              type="button"
              onClick={toggleTheme}
              className="btn-icon hidden sm:inline-grid"
              aria-label={`Cambiar a modo ${theme === "dark" ? "claro" : "oscuro"}`}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                aria-hidden="true"
              >
                {theme === "dark" ? (
                  <path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z" />
                ) : (
                  <>
                    <circle cx="12" cy="12" r="4" />
                    <path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5" />
                  </>
                )}
              </svg>
            </button>
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              className="btn !px-3 !py-2 sm:!px-4 xl:hidden"
              aria-expanded={open}
              aria-controls="menu-overlay"
            >
              {open ? "Cerrar" : "Menú"}
            </button>
          </div>
        </div>
      </header>

      <div
        id="menu-overlay"
        className="menu-overlay xl:hidden"
        data-open={open}
        aria-hidden={!open}
        {...(!open ? { inert: true } : {})}
      >
        <nav aria-label="Menú móvil" className="wrap flex h-full flex-col justify-center gap-1 pt-16">
          {NAV.map((n, i) => (
            <div key={n.href} className="overflow-hidden">
              <Link
                href={n.href}
                onClick={() => setOpen(false)}
                className="display t-xl max-[480px]:!text-[min(var(--step-4),8.8vw)]"
                style={{ ["--i" as string]: i }}
              >
                {n.label}
              </Link>
            </div>
          ))}
          <button type="button" onClick={toggleTheme} className="btn mt-8 w-fit">
            {theme === "dark" ? "Modo claro" : "Modo oscuro"}
          </button>
          <p className="mono muted mt-4">StereoFace · Colombia</p>
        </nav>
      </div>
    </>
  );
}
