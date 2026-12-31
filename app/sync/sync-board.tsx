import { CompanionPanel } from "@/app/sync/companion-panel";
import { excludedCourse } from "@/app/sync/exclusions";
import { releaseFields, changeKey } from "@/app/sync/merge";

import { clock } from "@/app/dates";
import { type Data } from "@/app/model";
import { useInfo } from "@/app/settings/use-info";
import { RefreshCw } from "lucide-react";

export function SyncBoard({
  data,
  save,
}: {
  data: Data;
  save: (d: Data) => void;
}) {
  const { info, msg } = useInfo();
  return (
    <section className="card pilot">
      <header>
        <h2>
          <RefreshCw size={19} /> Sync activity
        </h2>
        <small>
          {data.items.filter((i) => i.imported).length} imported items
        </small>
      </header>
      <p>
        Calendar and file imports are available. Direct Avenue API access is not
        connected.
      </p>
      <CompanionPanel />
      {msg && <p role="alert">{msg}</p>}
      {info &&
        Object.entries(info.health).map(([name, h]) => (
          <div key={name} className="cut">
            <b>{name}</b>
            <span>
              {h.ok
                ? h.count + " matches · " + h.held + " held"
                : "Failed · check subscription"}{" "}
              · {new Date(h.at).toLocaleString()}
            </span>
          </div>
        ))}
      <details>
        <summary>Courses to import</summary>
        <p>Applies to future changes. Existing work stays in place.</p>
        {data.courses.map((c, i) => (
          <label key={c} className="checkline">
            <input
              type="checkbox"
              disabled={data.archivedCourses?.includes(i)}
              checked={!data.excluded?.includes(i) && !excludedCourse(data, c)}
              onChange={() =>
                save({
                  ...data,
                  blockedCourses: data.blockedCourses?.filter(
                    (code) => code !== c,
                  ),
                  excluded:
                    data.excluded?.includes(i) || excludedCourse(data, c)
                      ? (data.excluded || []).filter((x) => x !== i)
                      : [...(data.excluded || []), i],
                })
              }
            />
            {c}
            {data.archivedCourses?.includes(i) ? " · Archived" : ""}
          </label>
        ))}
        {(data.blockedCourses || [])
          .filter((c) => !data.courses.includes(c))
          .map((c) => (
            <div key={c} className="cut">
              <span>{c} · excluded</span>
              <button
                className="ghost"
                onClick={() =>
                  save({
                    ...data,
                    blockedCourses: data.blockedCourses?.filter((x) => x !== c),
                  })
                }
              >
                Allow imports
              </button>
            </div>
          ))}
      </details>
      {!!data.blockedItems?.some((k) => {
        try {
          return (JSON.parse(k) as unknown[]).length < 5;
        } catch {
          return false;
        }
      }) && (
        <p className="hint">
          Legacy title-based exclusions are still enforced to avoid restoring
          removed work. They can cover more than one same-title source record.
        </p>
      )}
      {(data.conflicts || []).map((q, j) => {
        const old = data.items.find((x) => x.id === q.oldId);
        function resolve(use: boolean) {
          if (
            use &&
            (!old || old.status === "Attended" || old.status === "Completed")
          )
            return;
          save({
            ...data,
            conflicts: data.conflicts?.filter((x) => x !== q),
            items: data.items.map((i) =>
              i !== old
                ? i
                : use
                  ? {
                      ...i,
                      date: q.incoming.date,
                      ...(q.incoming.calendarOccurrence
                        ? {
                            title: q.incoming.title,
                            calendarOccurrence: q.incoming.calendarOccurrence,
                            group: q.incoming.group,
                          }
                        : {}),
                      ...releaseFields(i, q.incoming),
                      room: q.incoming.room || i.room,
                      url: q.incoming.providerRecordId
                        ? i.url || q.incoming.url
                        : q.incoming.url || i.url,
                      time: q.incoming.time,
                      end: q.incoming.end,
                      external: q.incoming.providerRecordId
                        ? i.external || q.incoming.external
                        : q.incoming.external || i.external,
                      ignoredChange: undefined,
                    }
                  : { ...i, ignoredChange: changeKey(q.incoming) },
            ),
          });
        }
        return (
          <div className="decision" key={j}>
            <strong>
              {q.incoming.title} · {data.courses[q.incoming.c]}
            </strong>
            <p>
              {old
                ? "Saved " + old.date + " " + clock(old.time)
                : "Original removed"}{" "}
              · {q.incoming.source} suggests {q.incoming.date}{" "}
              {clock(q.incoming.time)}
            </p>
            {old && q.incoming.end !== old.end && q.incoming.end && (
              <p>
                End time: {clock(old.end || "") || "Not set"} →{" "}
                {clock(q.incoming.end)}
              </p>
            )}
            {old && q.incoming.room && q.incoming.room !== old.room && (
              <p>
                Room: {old.room || "Not set"} → {q.incoming.room}
              </p>
            )}
            {old &&
              q.incoming.sourceKey &&
              q.incoming.assigned !== old.assigned && (
                <p>
                  Release: {old.assigned || "Not set"} → {q.incoming.assigned}
                </p>
              )}
            {old && q.incoming.url && q.incoming.url !== old.url && (
              <p>
                Source link also changes.{" "}
                <a href={q.incoming.url} target="_blank" rel="noreferrer">
                  View new link
                </a>
              </p>
            )}
            <div className="actions">
              {old &&
                old.status !== "Attended" &&
                old.status !== "Completed" && (
                  <button className="primary" onClick={() => resolve(true)}>
                    Use new date
                  </button>
                )}
              <button className="ghost" onClick={() => resolve(false)}>
                Dismiss
              </button>
            </div>
          </div>
        );
      })}
      <details>
        <summary>Import history</summary>
        {!data.trail?.length && (
          <p>New file imports and calendar changes will appear here.</p>
        )}
        {data.trail?.map((l, i) => (
          <div className="cut" key={i}>
            <span>
              {l.source} · {new Date(l.time).toLocaleString()}
            </span>
            <small>
              {l.added} new · {l.updated} updated · {l.held} held
            </small>
          </div>
        ))}
      </details>
    </section>
  );
}
