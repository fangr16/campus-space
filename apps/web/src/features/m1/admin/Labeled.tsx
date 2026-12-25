import { type ReactNode, useId } from "react";

interface LabeledProps {
  label: string;
  className: string;
  /** Renders the control with the id the label points at. */
  children: (id: string) => ReactNode;
}

/** A visible label tied to an antd control by id, so clicking it focuses the control. */
export function Labeled({ label, className, children }: LabeledProps) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id}>{label}</label>
      {children(id)}
    </div>
  );
}
