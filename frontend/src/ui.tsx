import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CircleDashed,
  Inbox,
  LoaderCircle,
  X,
} from "lucide-react";
import type { ReactNode } from "react";
import type { Event } from "./types";

export function PageTitle({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <header className="page-title">
      <div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {children}
    </header>
  );
}
export function Panel({
  title,
  subtitle,
  children,
  extra,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  extra?: ReactNode;
}) {
  return (
    <section className="panel">
      <header className="panel-heading">
        <div>
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {extra}
      </header>
      {children}
    </section>
  );
}
export function Badge({ value }: { value: string }) {
  return (
    <span className={"badge tone-" + value.toLowerCase().replaceAll(" ", "-")}>
      <span />
      {value.replaceAll("_", " ")}
    </span>
  );
}
export function date(value: string, full = false) {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    ...(full ? { year: "numeric" } : {}),
  }).format(new Date(value));
}
export function short(id: string) {
  return id.slice(0, 8);
}
export function name(value: string) {
  return value
    .replaceAll("_", " ")
    .replace(/^./, (first) => first.toUpperCase());
}
export function State({
  loading,
  error,
  empty,
  retry,
}: {
  loading?: boolean;
  error?: string;
  empty?: string;
  retry?: () => void;
}) {
  if (error)
    return (
      <div className="state error" role="alert">
        <AlertCircle size={19} />
        <span>{error}</span>
        {retry && (
          <button className="button secondary" onClick={retry}>
            Retry
          </button>
        )}
      </div>
    );
  if (loading)
    return (
      <div className="state" role="status">
        <LoaderCircle size={18} className="spin" /> Loading…
      </div>
    );
  return (
    <div className="state">
      <Inbox size={19} /> {empty || "No records to display."}
    </div>
  );
}
export function Notice({ value }: { value: string }) {
  return value ? (
    <div className="state success" role="status">
      <Check size={18} />
      {value}
    </div>
  ) : null;
}
export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}
export function Pager({
  offset,
  size = 25,
  next,
  change,
}: {
  offset: number;
  size?: number;
  next: boolean;
  change: (value: number) => void;
}) {
  return (
    <footer className="pager">
      <span>Page {Math.floor(offset / size) + 1}</span>
      <button
        className="button secondary"
        aria-label="Previous page"
        disabled={!offset}
        onClick={() => change(offset - size)}
      >
        <ArrowLeft size={15} />
      </button>
      <button
        className="button secondary"
        aria-label="Next page"
        disabled={!next}
        onClick={() => change(offset + size)}
      >
        <ArrowRight size={15} />
      </button>
    </footer>
  );
}
export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  return (
    <div className="modal-shade" onClick={close}>
      <section
        className="modal panel"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="panel-heading">
          <h2>{title}</h2>
          <button
            className="icon-button"
            aria-label="Close dialog"
            onClick={close}
          >
            <X size={19} />
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}
export function EventsTable({
  events,
  open,
}: {
  events: Event[];
  open?: (event: Event) => void;
}) {
  if (!events.length)
    return <State empty="No security activity matches these filters." />;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Event</th>
            <th>Severity</th>
            <th>Decision</th>
            <th>Correlation</th>
            <th>Time</th>
            {open && (
              <th>
                <span className="sr-only">Details</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {events.map((event) => (
            <tr key={event.id}>
              <td>
                <div className="event-name">
                  <CircleDashed size={15} />
                  <div>
                    {name(event.category)}
                    {event.demo && <small className="muted ml-2">Demo</small>}
                  </div>
                </div>
              </td>
              <td>
                <Badge value={event.severity} />
              </td>
              <td>{event.decision ? <Badge value={event.decision} /> : "—"}</td>
              <td className="mono muted">{short(event.correlation_id)}</td>
              <td className="muted">{date(event.created_at)}</td>
              {open && (
                <td>
                  <button
                    className="icon-button"
                    aria-label={"Open " + name(event.category)}
                    onClick={() => open(event)}
                  >
                    <ArrowRight size={16} />
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
