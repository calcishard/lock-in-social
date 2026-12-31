import { deviceKey } from "@/app/client";
import { control, useInfo } from "@/app/settings/use-info";
import { Policies } from "@/app/settings/welcome";
import type { Navigate } from "@/app/shell/navigation";
import {
  Download,
  Eye,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { useEffect, useState } from "react";

type Settings = {
  large: boolean;
  contrast: boolean;
  calm: boolean;
  list: boolean;
};
function preference() {
  try {
    return JSON.parse(
      localStorage.getItem(deviceKey("access")) || "{}",
    ) as Settings;
  } catch {
    return {} as Settings;
  }
}
function applyView(p: Settings) {
  for (const k of ["large", "contrast", "calm", "list"] as const)
    document.documentElement.classList.toggle("view-" + k, !!p[k]);
}

export function useView(handle: string) {
  useEffect(() => {
    applyView(preference());
  }, [handle]);
}

export function Centre({
  handle,
  go,
  ready,
  setup,
  refresh,
}: {
  handle: string;
  go?: Navigate;
  setup?: boolean;
  refresh?: () => void;
  ready: boolean;
}) {
  const { info, update, msg, say, busy } = useInfo();
  const [view, change] = useState(preference),
    [phrase, type] = useState(""),
    [exporting, wait] = useState(false);
  async function download() {
    wait(true);
    say("");
    try {
      const data = await control(undefined, "?export=1");
      const device: Record<string, string | null> = {};
      for (const k of Object.keys(localStorage))
        if (k.startsWith(handle + ":"))
          device[k.slice(handle.length + 1)] = localStorage.getItem(k);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(
        new Blob([JSON.stringify({ ...data, device }, null, 2)], {
          type: "application/json",
        }),
      );
      a.download = "lock-in-export.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      say(
        "Export prepared. Keep it private. It may contain room pins and links.",
      );
    } catch (e) {
      say((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <section className="card pilot centre">
      <header>
        <h2>
          <ShieldCheck /> Privacy &amp; account
        </h2>
        <small>@{handle}</small>
      </header>
      <details>
        <summary>
          <Eye size={18} /> Display &amp; accessibility
        </summary>
        {(
          [
            ["contrast", "High contrast"],
            ["large", "Larger text"],
            ["calm", "Reduce motion"],
            ["list", "List view for study rooms"],
          ] as const
        ).map(([k, label]) => (
          <label key={k} className="checkline">
            <input
              type="checkbox"
              checked={!!view[k]}
              onChange={() => {
                const p = { ...view, [k]: !view[k] };
                change(p);
                applyView(p);
                try {
                  localStorage.setItem(deviceKey("access"), JSON.stringify(p));
                } catch {
                  say("Preferences apply until you close this page.");
                }
              }}
            />
            {label}
          </label>
        ))}
        <small>These settings apply in this browser.</small>
      </details>
      {info && (
        <>
          <details>
            <summary>
              <SlidersHorizontal size={18} /> Social privacy
            </summary>
            {(
              [
                ["share", "Show friends when I’m studying"],
                ["ranked", "Show weekly minutes on my profile"],
                ["group", "Share daily minutes in my groups"],
                ["requests", "Accept new friend requests"],
              ] as const
            ).map(([k, label]) => (
              <label className="checkline" key={k}>
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={info[k]}
                  onChange={async () => {
                    if (
                      await update(
                        {
                          action: "privacy",
                          ranked: info.ranked,
                          share: info.share,
                          requests: info.requests,
                          group: info.group,
                          [k]: !info[k],
                        },
                        "Privacy settings saved.",
                      )
                    )
                      refresh?.();
                  }}
                />
                {label}
              </label>
            ))}
            <p>
              Your name and clock are visible at any table you join. For a
              private session, use the solo timer with live sharing off. Friends
              can see your profile and achievements.
            </p>
            {!setup && go && (
              <button className="text" onClick={() => go("friends")}>
                Manage friends and blocks
              </button>
            )}
          </details>
          <details>
            <summary>
              <RefreshCw size={18} /> Connections &amp; data
            </summary>
            <p>
              {info.devices} push subscriptions · {info.links.length} connected
              calendars
            </p>
            <div className="actions">
              {!setup && go && (
                <button className="text" onClick={() => go("imports")}>
                  Manage calendars
                </button>
              )}
              {info.devices > 0 && (
                <button
                  className="text"
                  disabled={busy}
                  onClick={async () => {
                    if (
                      await update(
                        { action: "devices" },
                        "All notification devices disconnected.",
                      )
                    ) {
                      try {
                        await (
                          await (
                            await navigator.serviceWorker.getRegistration()
                          )?.pushManager.getSubscription()
                        )?.unsubscribe();
                      } catch {}
                      location.reload();
                    }
                  }}
                >
                  Disconnect all push devices
                </button>
              )}
            </div>
            <p>
              Export the planner, profile and photos, friendships, group
              memberships, reports, settings and local data as JSON. Service
              keys, subscription secrets and sign-in details are excluded.
            </p>
            <button
              className="ghost"
              disabled={exporting || !ready || busy}
              onClick={download}
            >
              <Download size={16} />
              {exporting ? "Preparing…" : "Download my data"}
            </button>
          </details>
          <details id="feedback">
            <summary>
              <MessageSquare size={18} /> Feedback &amp; bug reports
            </summary>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const f = new FormData(form);
                if (
                  await update(
                    {
                      action: "feedback",
                      category: f.get("category"),
                      detail: f.get("detail"),
                    },
                    "Report saved for operator review.",
                  )
                )
                  form.reset();
              }}
            >
              <label>
                Report type
                <select name="category">
                  {["Bug", "Suggestion", "Safety", "Accessibility"].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
              <label>
                What happened?
                <textarea
                  name="detail"
                  maxLength={1200}
                  required
                  placeholder="Which page were you on? What did you expect?"
                />
              </label>
              <small>
                Reports are linked to your account. Leave out passwords, grades,
                calendar links and personal details. This inbox isn’t monitored
                in real time.
              </small>
              <button className="primary" disabled={busy}>
                Save report
              </button>
            </form>
            {info.reports.map((r) => (
              <p key={r.id}>
                <b>
                  {r.category} · {new Date(r.created).toLocaleDateString()}
                </b>{" "}
                {r.detail}
              </p>
            ))}
            {!!info.reports.length && (
              <button
                disabled={busy}
                className="text"
                onClick={() =>
                  confirm("Delete all your reports?") &&
                  void update({ action: "clearFeedback" }, "Reports deleted.")
                }
              >
                Clear reports
              </button>
            )}
          </details>
          <Policies />
          <details>
            <summary className="dangerLink">
              <Trash2 size={17} /> Delete account
            </summary>
            <p>
              This permanently removes your Lock In planner profile, work,
              activity, uploads, subscriptions, reports and friendships. Groups
              pass to the earliest remaining member. Empty groups close. Your
              school account, verified sign-in identity and external records
              stay intact. Contact the operator to erase the sign-in identity as
              well. Clear local data on any other devices separately.
            </p>
            <label>
              Type DELETE @{handle} to confirm
              <input
                autoComplete="off"
                value={phrase}
                onChange={(e) => type(e.target.value)}
              />
            </label>
            <button
              className="ghost dangerLink"
              disabled={
                busy || !ready || exporting || phrase !== "DELETE @" + handle
              }
              onClick={async () => {
                if (
                  !confirm(
                    "Permanently delete your Lock In account? This cannot be undone.",
                  )
                )
                  return;
                if (
                  await update(
                    { action: "delete", confirm: phrase },
                    "Account deleted.",
                  )
                ) {
                  try {
                    for (const k of Object.keys(localStorage))
                      if (k.startsWith(handle + ":"))
                        localStorage.removeItem(k);
                    await (
                      await (
                        await navigator.serviceWorker.getRegistration()
                      )?.pushManager.getSubscription()
                    )?.unsubscribe();
                  } catch {}
                  location.replace("/");
                }
              }}
            >
              Permanently delete account
            </button>
          </details>
        </>
      )}
      <p role="status">{msg || (!info ? "Loading your settings…" : "")}</p>
    </section>
  );
}
