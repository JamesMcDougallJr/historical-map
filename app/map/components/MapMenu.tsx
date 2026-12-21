"use client";

import { useState, useRef, useEffect } from "react";
import { SIGN_OUT_HREF, signInHref, useAccess } from "../utils/access";

interface MapMenuProps {
  onRefresh?: () => void;
  importHref: string;
  onSetDefaultView: () => void;
}

export function MapMenu({
  onRefresh,
  importHref,
  onSetDefaultView,
}: MapMenuProps): JSX.Element {
  const [isExpanded, setIsExpanded] = useState(false);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saved">("idle");
  const containerRef = useRef<HTMLDivElement>(null);
  const access = useAccess();
  // Import needs full access once login is on; until the check returns, show
  // it as before rather than flicker it in.
  const canImport = !access || access.fullAccess;

  // Close on tap/click outside
  useEffect(() => {
    if (!isExpanded) return;
    const handler = (e: MouseEvent | TouchEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setIsExpanded(false);
      }
    };
    document.addEventListener("mousedown", handler);
    document.addEventListener("touchstart", handler);
    return () => {
      document.removeEventListener("mousedown", handler);
      document.removeEventListener("touchstart", handler);
    };
  }, [isExpanded]);

  const handleSetDefaultView = () => {
    onSetDefaultView();
    // Stay open so "Saved ✓" is visible — this is the action's only feedback.
    setSaveStatus("saved");
    setTimeout(() => setSaveStatus("idle"), 1500);
  };

  const itemClass =
    "block px-4 py-2.5 text-sm text-white hover:bg-slate-800/50 text-left w-full";

  return (
    <div ref={containerRef} className="relative">
      <button
        onClick={() => setIsExpanded(!isExpanded)}
        className="p-2 bg-black/60 hover:bg-black/80 backdrop-blur-sm rounded-lg text-white shadow-lg transition-colors"
        aria-label="Map actions"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="currentColor"
        >
          <circle cx="12" cy="5" r="1.5" />
          <circle cx="12" cy="12" r="1.5" />
          <circle cx="12" cy="19" r="1.5" />
        </svg>
      </button>

      {isExpanded && (
        <div className="absolute top-12 right-0 w-56 bg-slate-900/95 backdrop-blur-sm rounded-lg shadow-xl border border-slate-700 overflow-hidden z-10">
          {onRefresh && (
            <button
              onClick={() => {
                onRefresh();
                setIsExpanded(false);
              }}
              className={itemClass}
            >
              Refresh
            </button>
          )}
          {canImport && (
            <a href={importHref} className={itemClass}>
              Import Events
            </a>
          )}
          <button onClick={handleSetDefaultView} className={itemClass}>
            {saveStatus === "saved" ? "Saved ✓" : "Set as Default View"}
          </button>
          {access?.authEnabled && (
            <div className="border-t border-slate-700">
              {access.signedIn ? (
                <>
                  {access.email && (
                    <div className="px-4 pt-2.5 text-xs text-slate-400 truncate">
                      {access.email}
                    </div>
                  )}
                  {!access.fullAccess && (
                    <div className="px-4 pt-1 text-xs text-slate-400">
                      This account can only see the preview.
                    </div>
                  )}
                  <a href={SIGN_OUT_HREF} className={itemClass}>
                    Sign out
                  </a>
                </>
              ) : (
                <a href={signInHref("/map")} className={itemClass}>
                  Sign in
                </a>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
