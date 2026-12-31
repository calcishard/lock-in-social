import { api, post } from "@/app/client";
import { RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";

export function Feeds({ read }: { read: () => void }) {
  const [list, set] = useState<
      { source: string; checked: number; count: number }[]
    >([]),
    [msg, tell] = useState(""),
    [link, input] = useState(""),
    [source, pick] = useState("Avenue"),
    [busy, wait] = useState(false);
  useEffect(() => {
    api("/api/feeds")
      .then((r) => r.json())
      .then((r) => {
        if (Array.isArray(r)) set(r);
      })
      .catch(() => tell("Unable to load subscriptions."));
  }, []);
  async function send(source: string, action: string) {
    wait(true);
    tell("Checking…");
    try {
      const out = await post<
        | typeof list
        | {
            links: typeof list;
            result: {
              count: number;
              added: number;
              updated: number;
              held: number;
              cancelled?: number;
            };
          }
      >("feeds", {
        source,
        action,
        url: action === "connect" ? link : undefined,
      });
      if (Array.isArray(out)) {
        set(out);
        tell("Disconnected. Previously imported events are retained.");
      } else {
        set(out.links);
        tell(
          out.result.count +
            " matching upcoming events. " +
            out.result.added +
            " added, " +
            out.result.updated +
            " updated · " +
            out.result.held +
            " changes held for review · " +
            (out.result.cancelled || 0) +
            " explicit future cancellations removed.",
        );
        input("");
        read();
      }
    } catch (e) {
      tell((e as Error).message);
    } finally {
      wait(false);
      window.dispatchEvent(new Event("sync-health"));
    }
  }
  return (
    <section className="card">
      <header>
        <h2>Calendar subscriptions</h2>
        <RefreshCw size={18} />
      </header>
      <p className="hint">
        If available, connect a private Avenue calendar feed or a dedicated
        Mosaic timetable calendar published from Outlook. Use a subscription
        link, never a password. Only events identifying a supported course are
        matched. Explicit cancellations are reconciled; absent events are not
        treated as cancellations. Confirm timetable breaks and room changes.
      </p>
      {list.map((x) => (
        <div className="entry full" key={x.source}>
          <span>
            <strong>{x.source}</strong>
            <small>
              {x.count} matches · Checked {new Date(x.checked).toLocaleString()}
            </small>
          </span>
          <button
            disabled={busy}
            className="text"
            onClick={() => send(x.source, "refresh")}
          >
            Refresh
          </button>
          <button
            disabled={busy}
            className="text"
            onClick={() => send(x.source, "remove")}
          >
            Remove
          </button>
        </div>
      ))}
      <details>
        <summary>Add or change subscription</summary>
        <div className="pair field">
          <select
            aria-label="Subscription type"
            value={source}
            onChange={(e) => {
              pick(e.target.value);
              input("");
            }}
          >
            <option>Avenue</option>
            <option value="Mosaic">Mosaic via Outlook</option>
          </select>
          <input
            aria-label="Calendar subscription URL"
            value={link}
            onChange={(e) => input(e.target.value)}
            type="password"
            autoComplete="off"
            placeholder="https://…"
          />
        </div>
        <small>
          The private URL is stored on the server until you remove it. Feeds
          refresh on opening the planner, at most once per hour. Use only a
          calendar you control.
        </small>
        <div className="actions">
          <button
            className="primary"
            disabled={busy || !link.trim()}
            onClick={() => send(source, "connect")}
          >
            Connect calendar
          </button>
        </div>
      </details>
      <p role="status">{msg}</p>
    </section>
  );
}
