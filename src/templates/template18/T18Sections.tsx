"use client";

import Link from "next/link";

import EditableText from "@/components/inline-editor/EditableText";
import type {
  BackedBySection, ContactCardSection, FAQSection, GallerySection, HeroSection, RichTextSection, Section,
  ServicesSection, TeamSection, TestimonialsSection, UseCasesSection, ValuesSection,
} from "@/lib/pageSchema";
import type { TemplateProps } from "@/templates/registry";
import { initials, pad2, useSectionEditor } from "@/templates/shared/edit";
import { InboxHoneypot, InboxStatus, useInboxForm } from "@/templates/shared/inbox";
import { buildEmailLink, buildTelLink, buildWhatsAppLink } from "@/templates/shared/links";
import { isVideoUrl } from "@/lib/media";
import { GalleryLayout, GalleryMedia } from "@/templates/shared/gallery";
import { ownImage } from "@/templates/shared/photos";

type Hero = { photo?: { url: string; alt: string }; bookHref: string; compact: boolean; editing: boolean };
type Props<S> = { section: S; sectionIndex: number };

function Title({ value, fallback, onCommit }: { value: string; fallback: string; onCommit: (v: string) => void }) {
  return <EditableText as="h2" className="t18-h2" value={value || fallback} placeholder={fallback} onCommit={onCommit} />;
}

function HeroBlock({ section, sectionIndex, hero }: Props<HeroSection> & { hero: Hero }) {
  const { set } = useSectionEditor(section, sectionIndex);
  const photo = ownImage(section) ?? hero.photo;
  return (
    <section className="t18-hero" data-compact={hero.compact} data-photo={Boolean(photo)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {photo ? <img className="t18-hero-img" src={photo.url} alt={photo.alt} /> : null}
      <div className="t18-wrap t18-hero-copy">
        <EditableText as="h1" value={section.headline} placeholder="Headline" onCommit={(headline) => set({ headline })} />
        <EditableText as="p" value={section.subtext} placeholder="A line about your rooms and location" multiline onCommit={(subtext) => set({ subtext })} />
        {hero.compact ? null : (
          <Link className="t18-btn" href={hero.bookHref}>
            <EditableText as="span" value={section.ctaText || "Check availability"} placeholder="Button text" onCommit={(ctaText) => set({ ctaText })} />
          </Link>
        )}
      </div>
    </section>
  );
}

/** Rooms and amenities (services) and reasons to stay (values) share a layout. */
function ListBlock({ section, sectionIndex, title }: Props<ServicesSection | ValuesSection> & { title: string }) {
  const { enabled, setItem } = useSectionEditor(section, sectionIndex);
  const items = enabled ? section.items : section.items.filter((i) => i.title?.trim());
  if (!items.length) return null;
  return (
    <section className={`t18-section t18-${section.type}`}>
      <div className="t18-wrap">
        <h2 className="t18-h2">{title}</h2>
        <ul className="t18-cards">
          {items.map((item, idx) => (
            <li key={idx}>
              <span className="t18-num" aria-hidden="true">{pad2(idx + 1)}</span>
              <EditableText as="h3" value={item.title} placeholder="Name" onCommit={(t) => setItem("items", items, idx, { title: t })} />
              <EditableText as="p" value={item.desc} placeholder="Description" multiline onCommit={(desc) => setItem("items", items, idx, { desc })} />
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function TextBlock({ section, sectionIndex }: Props<RichTextSection>) {
  const { enabled, set } = useSectionEditor(section, sectionIndex);
  if (!enabled && !section.title?.trim() && !section.body?.trim()) return null;
  return (
    <section className="t18-section">
      <div className="t18-wrap t18-prose">
        <Title value={section.title} fallback="Our story" onCommit={(title) => set({ title })} />
        {/* The body is the site's saved rich text, as in the other designs. */}
        <div dangerouslySetInnerHTML={{ __html: section.body || "" }} />
      </div>
    </section>
  );
}

function GalleryBlock({ section, sectionIndex }: Props<GallerySection>) {
  const { enabled, set } = useSectionEditor(section, sectionIndex);
  const images = (section.images ?? []).filter((i) => i.url);
  if (!enabled && !images.length) return null;
  return (
    <section className="t18-section">
      <div className="t18-wrap">
        <Title value={section.title} fallback="Inside" onCommit={(title) => set({ title })} />
        <GalleryLayout section={section}>
          <ul className="t18-gallery">
            {images.map((img, idx) => (
              <li key={idx}>
                {isVideoUrl(img.url) ? <GalleryMedia img={img} /> : (
                  <a href={img.url} target="_blank" rel="noreferrer"><GalleryMedia img={img} alt={img.alt || "Photo"} /></a>
                )}
              </li>
            ))}
          </ul>
        </GalleryLayout>
      </div>
    </section>
  );
}

function UseCasesBlock({ section, sectionIndex }: Props<UseCasesSection>) {
  const { enabled, set, setItem } = useSectionEditor(section, sectionIndex);
  const items = enabled ? section.items : section.items.filter((i) => i.title?.trim());
  if (!items.length) return null;
  return (
    <section className="t18-section">
      <div className="t18-wrap">
        <Title value={section.title} fallback="Stays" onCommit={(title) => set({ title })} />
        {section.description ? <p className="t18-lead">{section.description}</p> : null}
        <ul className="t18-cards">
          {items.map((item, idx) => (
            <li key={idx}>
              <EditableText as="h3" value={item.title} placeholder="Name" onCommit={(t) => setItem("items", items, idx, { title: t })} />
              <EditableText as="p" value={item.description} placeholder="Description" multiline onCommit={(d) => setItem("items", items, idx, { description: d })} />
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function TestimonialsBlock({ section, sectionIndex }: Props<TestimonialsSection>) {
  const { enabled, set, setItem } = useSectionEditor(section, sectionIndex);
  const items = enabled ? section.items : section.items.filter((i) => i.quote?.trim());
  if (!items.length) return null;
  return (
    <section className="t18-section t18-quotes">
      <div className="t18-wrap">
        <Title value={section.title} fallback="From our guests" onCommit={(title) => set({ title })} />
        <ul className="t18-cards">
          {items.map((t, idx) => (
            <li key={idx}>
              <EditableText as="blockquote" value={t.quote} placeholder="Guest's words" multiline onCommit={(quote) => setItem("items", items, idx, { quote })} />
              <p className="t18-muted">{[t.name, t.role, t.company].filter(Boolean).join(", ")}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function FaqBlock({ section, sectionIndex }: Props<FAQSection>) {
  const { enabled, set, setItem } = useSectionEditor(section, sectionIndex);
  const items = enabled ? section.items : section.items.filter((i) => i.question?.trim());
  if (!items.length) return null;
  return (
    <section className="t18-section">
      <div className="t18-wrap t18-prose">
        <Title value={section.title} fallback="Good to know" onCommit={(title) => set({ title })} />
        {items.map((f, idx) => (
          <details key={idx} open={enabled}>
            <summary>
              <EditableText value={f.question} placeholder="Question" onCommit={(question) => setItem("items", items, idx, { question })} />
            </summary>
            <EditableText as="p" value={f.answer} placeholder="Answer" multiline onCommit={(answer) => setItem("items", items, idx, { answer })} />
          </details>
        ))}
      </div>
    </section>
  );
}

function TeamBlock({ section, sectionIndex }: Props<TeamSection>) {
  const { enabled, set, setItem } = useSectionEditor(section, sectionIndex);
  const members = enabled ? section.members : section.members.filter((m) => m.name?.trim());
  if (!members.length) return null;
  return (
    <section className="t18-section">
      <div className="t18-wrap">
        <Title value={section.title} fallback="Your hosts" onCommit={(title) => set({ title })} />
        {section.subtitle ? <p className="t18-lead">{section.subtitle}</p> : null}
        <ul className="t18-cards">
          {members.map((m, idx) => (
            <li key={idx}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {m.photoUrl ? <img className="t18-face" src={m.photoUrl} alt="" loading="lazy" /> : <span className="t18-face" aria-hidden="true">{initials(m.name ?? "")}</span>}
              <EditableText as="h3" value={m.name} placeholder="Name" onCommit={(name) => setItem("members", members, idx, { name })} />
              <EditableText as="p" className="t18-muted" value={m.role} placeholder="Role" onCommit={(role) => setItem("members", members, idx, { role })} />
              {m.bio ? <p>{m.bio}</p> : null}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function BackedByBlock({ section, sectionIndex }: Props<BackedBySection>) {
  const { enabled, set } = useSectionEditor(section, sectionIndex);
  const logos = section.logos.filter((l) => l.name?.trim() || l.url);
  if (!enabled && !logos.length) return null;
  return (
    <section className="t18-section t18-logos">
      <div className="t18-wrap">
        <Title value={section.title} fallback="Find us on" onCommit={(title) => set({ title })} />
        <ul>
          {logos.map((l, idx) => (
            // eslint-disable-next-line @next/next/no-img-element
            <li key={idx}>{l.url ? <img src={l.url} alt={l.name} loading="lazy" /> : l.name}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function ContactBlock({ section, profile }: { section: ContactCardSection; profile: TemplateProps["profile"] }) {
  const inbox = useInboxForm();
  return (
    <section className="t18-section">
      <div className="t18-wrap t18-contact" data-form={section.showForm}>
        <div>
          <h2 className="t18-h2">Talk to us</h2>
          {profile.address ? <p>{profile.address}</p> : null}
          {profile.phone ? <p><a href={buildTelLink(profile.phone)}>Call {profile.phone}</a></p> : null}
          {profile.whatsapp ? <p><a href={buildWhatsAppLink(profile.whatsapp)} target="_blank" rel="noreferrer">Message us on WhatsApp</a></p> : null}
          {profile.email ? <p><a href={buildEmailLink(profile.email)}>{profile.email}</a></p> : null}
          {section.mapLink && !section.mapLink.includes("output=embed") ? <p><a href={section.mapLink} target="_blank" rel="noreferrer">Get directions</a></p> : null}
        </div>
        {section.showForm ? (
          <form className="t18-form" onSubmit={inbox.onSubmit}>
            <InboxHoneypot />
            <label>Your name<input name="name" autoComplete="name" required /></label>
            <label>Phone<input name="phone" type="tel" autoComplete="tel" required /></label>
            <label>Email<input name="email" type="email" autoComplete="email" /></label>
            <label>Message<textarea name="message" rows={4} required /></label>
            <button type="submit" className="t18-btn" disabled={inbox.sending}>Send</button>
            <InboxStatus state={inbox.state} />
          </form>
        ) : null}
      </div>
    </section>
  );
}

export default function T18Section({ section, sectionIndex, hero, profile }: { section: Section; sectionIndex: number; hero: Hero; profile: TemplateProps["profile"] }) {
  switch (section.type) {
    case "hero": return <HeroBlock section={section} sectionIndex={sectionIndex} hero={hero} />;
    case "services": return <ListBlock section={section} sectionIndex={sectionIndex} title="Rooms & comforts" />;
    case "values": return <ListBlock section={section} sectionIndex={sectionIndex} title="Why stay with us" />;
    case "richtext": return <TextBlock section={section} sectionIndex={sectionIndex} />;
    case "gallery": return <GalleryBlock section={section} sectionIndex={sectionIndex} />;
    case "use_cases": return <UseCasesBlock section={section} sectionIndex={sectionIndex} />;
    case "testimonials": return <TestimonialsBlock section={section} sectionIndex={sectionIndex} />;
    case "faq": return <FaqBlock section={section} sectionIndex={sectionIndex} />;
    case "team": return <TeamBlock section={section} sectionIndex={sectionIndex} />;
    case "backed_by": return <BackedByBlock section={section} sectionIndex={sectionIndex} />;
    case "contact_card": return <ContactBlock section={section} profile={profile} />;
    default: return null;
  }
}
