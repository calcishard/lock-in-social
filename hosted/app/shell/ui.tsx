import {
  CodeXml,
  MessagesSquare,
  Network,
  SquareTerminal,
  X,
} from "lucide-react";
import React, { useEffect, useRef } from "react";

const icons = [SquareTerminal, CodeXml, Network, MessagesSquare];
export const ds = {
  weekday: "long",
  month: "long",
  day: "numeric",
  year: "numeric",
} as const;
export const safe = (v: string) => (/^https?:\/\//i.test(v) ? v : "");
export function CourseIcon({ c }: { c: number }) {
  const I = icons[c % icons.length];
  return (
    <span className={"course-icon c" + c}>
      <I size={21} />
    </span>
  );
}

export function Button({
  children,
  onClick,
  kind = "",
  title,
  disabled = false,
}: {
  children: React.ReactNode;
  onClick: () => void;
  kind?: string;
  title?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={kind}
      title={title}
      aria-label={title}
    >
      {children}
    </button>
  );
}

export function Meter({ value, max }: { value: number; max: number }) {
  return (
    <div className="meter">
      <div
        style={{ width: Math.min(100, (value / Math.max(1, max)) * 100) + "%" }}
      />
    </div>
  );
}

export function Dialog({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="inside">
        <header>
          <h2>{title}</h2>
          <Button title="Close" onClick={close} kind="icon">
            <X />
          </Button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

export function footer(label: string, close: () => void) {
  return (
    <div className="actions bottom">
      <Button kind="ghost" onClick={close}>
        Cancel
      </Button>
      <button className="primary" type="submit">
        {label}
      </button>
    </div>
  );
}
