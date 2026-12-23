"use client";

import EditableText from "@/components/inline-editor/EditableText";
import type { TeamSection } from "@/lib/pageSchema";
import { initials, useSectionEditor } from "@/templates/shared/edit";
import { IconArrow } from "../icons";
import Img from "../parts/Img";

/** The people behind the shop: glass cards with a tall photo. */
export default function Team({ section, sectionIndex }: { section: TeamSection; sectionIndex?: number }) {
  const { enabled, set, setItem } = useSectionEditor(section, sectionIndex);
  if (!enabled && !section.members?.some((m) => m.name?.trim())) return null;
  const members = enabled ? (section.members?.length ? section.members : [{ name: "", role: "", bio: "" }]) : section.members.filter((m) => m.name?.trim());

  return (
    <section className="gx-section">
      <div className="gx-container">
        <header className="gx-head gx-reveal">
          <EditableText as="h2" className="gx-h2" value={section.title || (enabled ? "" : "The people here")} placeholder="The people here" onCommit={(next) => set({ title: next })} />
          {section.subtitle || enabled ? (
            <EditableText as="p" className="gx-note" value={section.subtitle || ""} placeholder="Subtitle (optional)" multiline onCommit={(next) => set({ subtitle: next })} />
          ) : null}
        </header>
        <ul className="gx-team">
          {members.map((m, idx) => (
            <li key={idx} className="gx-person gx-glass gx-reveal" style={{ ["--d" as string]: idx % 4 }}>
              <span className="gx-person-photo">{m.photoUrl ? <Img src={m.photoUrl} alt={m.name || "Team member"} /> : <span aria-hidden="true">{initials(m.name ?? "")}</span>}</span>
              <div>
                <EditableText as="h3" className="gx-h3" value={m.name ?? ""} placeholder="Name" onCommit={(next) => setItem("members", members, idx, { name: next })} />
                {m.role || enabled ? <EditableText as="p" className="gx-person-role" value={m.role ?? ""} placeholder="Role" onCommit={(next) => setItem("members", members, idx, { role: next })} /> : null}
                {m.bio || enabled ? <EditableText as="p" value={m.bio ?? ""} placeholder="Short bio" multiline onCommit={(next) => setItem("members", members, idx, { bio: next })} /> : null}
                {m.linkedinUrl && m.linkedinUrl !== "#" ? (
                  <a className="gx-link" href={m.linkedinUrl} target="_blank" rel="noreferrer">
                    Profile <IconArrow size={14} />
                  </a>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
