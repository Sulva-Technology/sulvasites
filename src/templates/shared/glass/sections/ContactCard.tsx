"use client";

import type { ContactCardSection } from "@/lib/pageSchema";
import { InboxHoneypot, InboxStatus, useInboxForm } from "@/templates/shared/inbox";
import { buildEmailLink, buildTelLink, buildWhatsAppLink } from "@/templates/shared/links";
import { directionsHref, useGlass } from "../ctx";
import { IconArrow, IconChat, IconMail, IconPhone, IconPin } from "../icons";
import Email from "../parts/Email";
import Hours from "../parts/Hours";

/** Ways to reach the shop beside a message form, or a map when the form is off. */
export default function ContactCard({ section, anchor }: { section: ContactCardSection; anchor?: boolean }) {
  const { profile, hours, pageKind } = useGlass();
  const inbox = useInboxForm();
  const link = section.mapLink?.trim() ?? "";
  const embed = link.includes("output=embed")
    ? link
    : profile.address
      ? `https://maps.google.com/maps?q=${encodeURIComponent(profile.address)}&t=&z=15&ie=UTF8&iwloc=&output=embed`
      : null;
  const mapHref = link && !link.includes("output=embed") ? link : profile.address ? directionsHref(profile.address) : null;

  return (
    <section id={anchor ? "contact" : undefined} className="gx-section">
      <div className="gx-container">
        <div className="gx-contact gx-glass gx-reveal" data-side={section.showForm || !!embed}>
          <div>
            <h2 className="gx-h2">{section.showForm ? "Ask us anything" : "Talk to us"}</h2>
            <p>Questions about a product, an order or delivery are all welcome.</p>
            <div className="gx-ways">
              {profile.phone ? <a href={buildTelLink(profile.phone)}><IconPhone /> {profile.phone}</a> : null}
              {profile.whatsapp ? <a href={buildWhatsAppLink(profile.whatsapp)} target="_blank" rel="noreferrer"><IconChat /> Message us on WhatsApp</a> : null}
              {profile.email ? <a href={buildEmailLink(profile.email)}><IconMail /> <span><Email value={profile.email} /></span></a> : null}
              {profile.address && mapHref ? <a href={mapHref} target="_blank" rel="noreferrer"><IconPin /> {profile.address}</a> : null}
            </div>
            {hours.length > 0 && pageKind !== "contact" ? (
              <div className="gx-contact-hours">
                <h3 className="gx-h3">Opening hours</h3>
                <Hours />
              </div>
            ) : null}
          </div>
          {section.showForm ? (
            <form className="gx-form" onSubmit={inbox.onSubmit}>
              <InboxHoneypot />
              <div className="gx-form-row">
                <label className="gx-field">
                  <span>Your name</span>
                  <input className="gx-input" name="name" autoComplete="name" required />
                </label>
                <label className="gx-field">
                  <span>Phone</span>
                  <input className="gx-input" name="phone" type="tel" autoComplete="tel" required />
                </label>
              </div>
              <label className="gx-field">
                <span>Email (optional)</span>
                <input className="gx-input" name="email" type="email" autoComplete="email" />
              </label>
              <label className="gx-field">
                <span>Message</span>
                <textarea className="gx-input" name="message" rows={4} />
              </label>
              <button type="submit" disabled={inbox.sending} className="gx-btn gx-btn-lg gx-btn-block">
                Send message <IconArrow size={18} />
              </button>
              <InboxStatus state={inbox.state} />
            </form>
          ) : embed ? (
            <iframe className="gx-map" title="Map" src={embed} loading="lazy" referrerPolicy="no-referrer-when-downgrade" />
          ) : null}
        </div>
      </div>
    </section>
  );
}
