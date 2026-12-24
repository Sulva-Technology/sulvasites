"use client";

import Link from "next/link";

import { buildEmailLink, buildTelLink, buildWhatsAppLink } from "@/templates/shared/links";
import { directionsHref, useGlass } from "../ctx";
import type { HeroProps } from "../design";
import { IconChat, IconMail, IconPhone, IconPin } from "../icons";
import Email from "../parts/Email";
import Hours from "../parts/Hours";
import Img, { Slash } from "../parts/Img";
import { useHero } from "./heroParts";

/** Heroes away from the home page, and the closing banner: a photo with one glass panel on it. */
export default function PageHero({ section, sectionIndex, closing = false }: HeroProps & { closing?: boolean }) {
  const { pageKind, pageLabel, profile, hours, baseUrl, photos: pool } = useGlass();
  const { photos, title, lead, cta, enabled } = useHero(section, sectionIndex, "Get in touch");
  const own = photos.length === 1 && photos !== pool;
  const pick = pageKind === "about" ? 1 : pageKind === "contact" ? 2 : 3;
  const photo = own ? photos[0] : closing && section.image?.url ? photos[0] : (photos[closing ? pick + 1 : pick] ?? photos[0]);

  if (closing) {
    return (
      <section className="gx-closing gx-photoband" data-photo={!!photo}>
        {photo ? <Img className="gx-band-img" src={photo.url} /> : null}
        <div className="gx-container">
          <div className="gx-panel gx-glass gx-reveal">
            {title("h2", "gx-h2")}
            {lead}
            {cta}
          </div>
        </div>
      </section>
    );
  }

  const contact = pageKind === "contact";
  const lines = contact
    ? [
        profile.phone ? { icon: <IconPhone />, label: "Call", value: profile.phone, href: buildTelLink(profile.phone), out: false } : null,
        profile.whatsapp ? { icon: <IconChat />, label: "WhatsApp", value: "Message us", href: buildWhatsAppLink(profile.whatsapp), out: true } : null,
        profile.email ? { icon: <IconMail />, label: "Email", value: profile.email, href: buildEmailLink(profile.email), out: false } : null,
        profile.address ? { icon: <IconPin />, label: "Visit", value: profile.address, href: directionsHref(profile.address), out: true } : null,
      ].filter((l) => l !== null)
    : [];

  return (
    <section className="gx-phero gx-photoband" data-photo={!!photo}>
      {photo ? <Img className="gx-band-img" src={photo.url} alt={photo.alt} eager /> : null}
      <div className="gx-container">
        <div className="gx-panel gx-glass">
          {pageKind === "extra" && pageLabel ? (
            <nav className="gx-crumbs" aria-label="Breadcrumb">
              <Link href={`${baseUrl}/`}>Home</Link>
              <Slash />
              <span aria-current="page">{pageLabel}</span>
            </nav>
          ) : null}
          {title("h1", "gx-h1")}
          {lead}
          {contact ? null : cta}
        </div>
        {lines.length ? (
          <ul className="gx-reach">
            {lines.map((l) => (
              <li key={l.label}>
                <a className="gx-glass" href={l.href} {...(l.out ? { target: "_blank", rel: "noreferrer" } : {})}>
                  {l.icon}
                  <span>
                    {l.label}
                    <b>{l.label === "Email" ? <Email value={l.value} /> : l.value}</b>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        ) : null}
        {contact && (hours.length || enabled) ? (
          <div className="gx-glass gx-phero-hours">
            <h2 className="gx-h3">Opening hours</h2>
            <Hours />
          </div>
        ) : null}
      </div>
    </section>
  );
}
