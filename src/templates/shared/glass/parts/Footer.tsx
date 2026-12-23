"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import EditableText from "@/components/inline-editor/EditableText";
import { useInlineEditor } from "@/components/inline-editor/InlineEditorContext";
import { buildEmailLink, buildTelLink, buildWhatsAppLink, navPageHref } from "@/templates/shared/links";
import { directionsHref, shopHref, useGlass } from "../ctx";
import Email from "./Email";
import Hours from "./Hours";
import Img from "./Img";

const SOCIALS: Array<[key: string, label: string]> = [
  ["instagram", "Instagram"],
  ["tiktok", "TikTok"],
  ["facebook", "Facebook"],
  ["twitter", "X"],
  ["youtube", "YouTube"],
  ["linkedin", "LinkedIn"],
];

/** Closing band in the deep brand colour: brand, tagline, shop search and mode, then links, help and hours. */
export default function Footer({ logoUrl }: { logoUrl: string | null }) {
  const { baseUrl, navPages, profile, hours, shop, mode, toggleMode, design } = useGlass();
  const editor = useInlineEditor();
  const router = useRouter();
  const [q, setQ] = useState("");
  const socials = (profile.socials || {}) as Record<string, unknown>;
  const navLabels = (socials.nav_labels as Record<string, string>) || {};
  const activeSocials = SOCIALS.filter(([k]) => typeof socials[k] === "string" && socials[k]);
  const deliveryPage = navPages.find((p) => /deliver|shipping/i.test(p.label));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const term = q.trim();
    router.push(`${shopHref(baseUrl)}${term ? `?q=${encodeURIComponent(term)}` : ""}`);
  };

  const hasHelp = Boolean(profile.address || profile.phone || profile.email || profile.whatsapp || deliveryPage);

  return (
    <footer className="gx-footer">
      <div className="gx-container">
        <div className="gx-footer-grid">
          <div className="gx-footer-brand">
            <Link href={`${baseUrl}/`} className="gx-footer-name" aria-label={`${profile.business_name} home`}>
              {logoUrl ? (
                <Img src={logoUrl} alt={profile.business_name} />
              ) : (
                profile.business_name
              )}
            </Link>
            {profile.tagline || editor?.enabled ? (
              <EditableText
                as="p"
                value={profile.tagline || ""}
                placeholder="Tagline (optional)"
                multiline
                onCommit={(next) => editor?.updateProfileField?.("tagline", next)}
              />
            ) : null}
            {shop ? (
              <form className="gx-footer-search" role="search" onSubmit={submit}>
                <label htmlFor="gx-footer-q" className="gx-sr">
                  Search the shop
                </label>
                <input
                  id="gx-footer-q"
                  type="search"
                  inputMode="search"
                  enterKeyHint="search"
                  autoComplete="off"
                  placeholder={design.words.search}
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
                <button type="submit" className="gx-btn">
                  Search
                </button>
              </form>
            ) : null}
            <button type="button" className="gx-modechip" onClick={toggleMode}>
              {mode === "dark" ? "Light mode" : "Dark mode"}
            </button>
          </div>

          <div>
            <p className="gx-footer-h">Explore</p>
            <div className="gx-footer-links">
              <Link href={`${baseUrl}/`}>{navLabels.home || "Home"}</Link>
              {navPages.map((p) => (
                <Link key={p.key} href={p.key === "shop" && shop ? shopHref(baseUrl) : navPageHref(baseUrl, p)}>
                  {p.label}
                </Link>
              ))}
              <Link href={`${baseUrl}/about`}>{navLabels.about || "About"}</Link>
              <Link href={`${baseUrl}/contact`}>{navLabels.contact || "Contact"}</Link>
            </div>
          </div>

          {shop ? (
            <div>
              <p className="gx-footer-h">Shop</p>
              <div className="gx-footer-links">
                <Link href={shopHref(baseUrl)}>All products</Link>
                {shop.categories.slice(0, 6).map((c) => (
                  <Link key={c.id} href={`${baseUrl}/shop/c/${c.slug}`}>
                    {c.name}
                  </Link>
                ))}
              </div>
            </div>
          ) : null}

          {hasHelp || hours.length || editor?.enabled ? (
            <div className="gx-footer-help">
              <p className="gx-footer-h">Help</p>
              <div className="gx-footer-links">
                {profile.phone ? <a href={buildTelLink(profile.phone)}>{profile.phone}</a> : null}
                {profile.email ? <a href={buildEmailLink(profile.email)}><Email value={profile.email} /></a> : null}
                {profile.whatsapp ? (
                  <a href={buildWhatsAppLink(profile.whatsapp)} target="_blank" rel="noreferrer">
                    WhatsApp
                  </a>
                ) : null}
                {deliveryPage ? <Link href={`${baseUrl}/p/${deliveryPage.key}`}>{deliveryPage.label}</Link> : null}
                {profile.address ? (
                  <>
                    <EditableText
                      as="span"
                      value={profile.address}
                      multiline
                      onCommit={(next) => editor?.updateProfileField?.("address", next)}
                    />
                    <a className="gx-footer-accent" href={directionsHref(profile.address)} target="_blank" rel="noreferrer">
                      Get directions
                    </a>
                  </>
                ) : null}
              </div>
              {hours.length || editor?.enabled ? (
                <div className="gx-footer-hours">
                  <p className="gx-footer-h">Opening hours</p>
                  <Hours className="gx-hours-footer" />
                </div>
              ) : null}
            </div>
          ) : null}

          {activeSocials.length ? (
            <div>
              <p className="gx-footer-h">Follow</p>
              <div className="gx-footer-links">
                {activeSocials.map(([k, label]) => (
                  <a key={k} href={socials[k] as string} target="_blank" rel="noreferrer">
                    {label}
                  </a>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        <div className="gx-footer-bar">
          <span>
            © {new Date().getFullYear()} {profile.business_name}
          </span>
          <span>
            Developed by{" "}
            <a href="https://sulvatech.com" target="_blank" rel="noreferrer">
              Sulvatech
            </a>
          </span>
        </div>
      </div>
    </footer>
  );
}
