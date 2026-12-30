import { clock, fmt } from "@/app/dates";
import { type Item } from "@/app/model";
import { Button, safe } from "@/app/shell/ui";
import { ExternalLink, Pencil } from "lucide-react";

export function ItemRow({
  i,
  open,
  course,
}: {
  course?: string;
  i: Item;
  open: (i: Item) => void;
}) {
  return (
    <div key={i.id} className="entry">
      <Button kind="rowmain" onClick={() => open(i)}>
        <span>
          <strong>{i.title}</strong>
          <small>
            {course && course + " · "}
            {i.type}
            {i.weight ? " · " + i.weight + "%" : ""}
            {i.source ? " · " + i.source : ""}
            {i.date ? " · " + fmt(i.date) + " " + clock(i.time) : ""}
            {!["Syllabus", "Material"].includes(i.type) ? " · " + i.status : ""}
          </small>
          {i.notes && <span className="excerpt">{i.notes}</span>}
        </span>
      </Button>
      {safe(i.url) && (
        <a
          href={safe(i.url)}
          target="_blank"
          rel="noreferrer"
          className="icon"
          aria-label={"Open " + i.title}
        >
          <ExternalLink size={17} />
        </a>
      )}
      <Button title="Edit item" kind="icon" onClick={() => open(i)}>
        <Pencil size={16} />
      </Button>
    </div>
  );
}
