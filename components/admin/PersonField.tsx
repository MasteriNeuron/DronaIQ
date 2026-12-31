"use client";

import { useState } from "react";
import { PersonSelect } from "./PersonSelect";

/** For forms rendered on the server that submit by field name: a student or staff picker that sends the chosen id under `name`. */
export function PersonField({ name, kind, idField, id, className, required }: { name: string; kind: "student" | "staff"; idField?: "id" | "user"; id?: string; className?: string; required?: boolean }) {
  const [value, setValue] = useState("");
  return (
    <>
      <PersonSelect kind={kind} idField={idField} id={id} className={className} required={required} value={value} onChange={setValue} />
      <input type="hidden" name={name} value={value} />
    </>
  );
}
