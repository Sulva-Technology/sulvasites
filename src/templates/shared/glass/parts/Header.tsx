"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

import EditableText from "@/components/inline-editor/EditableText";
import { useInlineEditor } from "@/components/inline-editor/InlineEditorContext";
import type { PageKey } from "@/lib/pageSchema";
import { formatNaira } from "@/lib/shop/money";
import { ModeToggle } from "@/templates/shared/colorMode";
import { buildTelLink, navPageHref } from "@/templates/shared/links";
import { shopHref, useGlass } from "../ctx";
import { IconArrow, IconChevronDown, IconClose, IconMenu, IconPhone, IconSearch } from "../icons";
import { dealProducts, productHref } from "../shop/helpers";
import { useBag } from "../shop/useBag";
import { useFocusTrap } from "../shop/useFocusTrap";
import Img from "./Img";

type NavItem = { id: string; href: string; label: string; active: boolean; coreKey?: PageKey };

/** Category links fit the bar by length, so long names never push the cart button off it. */
const NAV_CHARS = 46;

function fitting(labels: string[]): number {
  let room = NAV_CHARS;
  let n = 0;
  for (const label of labels) {
    room -= label.length + 2;
    if (room <= 0 || n === 5) break;
    n += 1;
  }
  return n;
}

function useNav(currentPage: PageKey | null, currentExtraKey: string | null | undefined) {
  const { baseUrl, navPages, profile, shop, pageKind } = useGlass();
  const labels = (((profile.socials || {}) as Record<string, unknown>).nav_labels as Record<string, string>) || {};
  const live = !!shop;
  const pages: NavItem[] = [
    ...navPages.filter((p) => !(live && p.key === "shop")).map((p) => ({ id: `p-${p.key}`, href: navPageHref(baseUrl, p), label: p.label, active: currentExtraKey === p.key })),
    { id: "about", coreKey: "about" as const, href: `${baseUrl}/about`, label: labels.about || "About", active: currentPage === "about" },
    { id: "contact", coreKey: "contact" as const, href: `${baseUrl}/contact`, label: labels.contact || "Contact", active: currentPage === "contact" },
  ];
  const home: NavItem = { id: "home", coreKey: "home", href: `${baseUrl}/`, label: labels.home || "Home", active: currentPage === "home" };
  const all: NavItem | null = shop
    ? { id: "shop", href: shopHref(baseUrl), label: navPages.find((p) => p.key === "shop")?.label || "Shop", active: pageKind === "shop" }
    : null;
  const cats: NavItem[] = shop
    ? [...shop.categories]
        .sort((a, b) => a.position - b.position)
        .filter((c) => shop.products.some((p) => p.categoryId === c.id))
        .map((c) => ({ id: c.id, href: `${baseUrl}/shop/c/${c.slug}`, label: c.name, active: false }))
    : [];
  const deals = shop && dealProducts(shop).length > 0 && !navPages.some((p) => p.key === "deals") ? { id: "deals", href: `${shopHref(baseUrl)}?sale=1`, label: "Deals", active: false } : null;
  return { labels, pages, home, all, cats, deals };
}

function MobileMenu({ nav, onClose, logo, toggle }: { nav: ReturnType<typeof useNav>; onClose: () => void; logo: ReactNode; toggle: ReactNode }) {
  const { profile, shop, baseUrl } = useGlass();
  const ref = useFocusTrap<HTMLDivElement>(onClose, "[data-autofocus]");
  const row = (it: NavItem) => (
    <Link key={it.id} href={it.href} aria-current={it.active ? "page" : undefined} onClick={onClose}>
      {it.label} <IconArrow size={16} />
    </Link>
  );
  return (
    <div ref={ref} className="gx-menu" role="dialog" aria-modal="true" aria-label="Menu" tabIndex={-1} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="gx-menu-sheet gx-glass">
        <div className="gx-menu-top">
          <span className="gx-brand">{logo}</span>
          {toggle}
          <button type="button" className="gx-icon" aria-label="Close menu" onClick={onClose} data-autofocus>
            <IconClose size={18} />
          </button>
        </div>
        <nav className="gx-menu-links" aria-label="Mobile">
          {nav.all ? <p>Shop</p> : null}
          {nav.all ? row({ ...nav.all, label: "Everything" }) : null}
          {nav.cats.map(row)}
          {nav.deals ? row(nav.deals) : null}
          {nav.all ? <p>More</p> : null}
          {[nav.home, ...nav.pages].map(row)}
        </nav>
        {shop ? (
          <Link className="gx-btn gx-btn-block" href={shopHref(baseUrl)} onClick={onClose}>
            See everything <IconArrow size={16} />
          </Link>
        ) : null}
        {profile.phone ? (
          <a className="gx-btn gx-btn-line gx-btn-block" href={buildTelLink(profile.phone)}>
            <IconPhone size={16} /> {profile.phone}
          </a>
        ) : null}
      </div>
    </div>
  );
}

/** Search box with product matches under it, used in the search sheet and in the bar of the grocery design. */
function SearchBox({ id, onDone, autoFocus = false }: { id: string; onDone: () => void; autoFocus?: boolean }) {
  const { baseUrl, shop, query, setQuery, shopViewKind, design } = useGlass();
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);
  if (!shop) return null;
  const listing = shopViewKind === "list" || shopViewKind === "category";
  const needle = query.trim().toLowerCase();
  const hits = needle && typing && !listing ? shop.products.filter((p) => p.name.toLowerCase().includes(needle)).slice(0, 5) : [];
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTyping(false);
    onDone();
    if (listing) return; // the list is already filtered as they type
    const q = query.trim();
    router.push(`${shopHref(baseUrl)}${q ? `?q=${encodeURIComponent(q)}` : ""}`);
  };
  return (
    <form
      className="gx-search"
      role="search"
      onSubmit={submit}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setTyping(false)}
      onKeyDown={(e) => e.key === "Escape" && setTyping(false)}
    >
      <label htmlFor={id} className="gx-sr">
        {design.words.search}
      </label>
      <IconSearch size={18} />
      <input
        id={id}
        ref={inputRef}
        type="search"
        enterKeyHint="search"
        autoComplete="off"
        placeholder={design.words.search}
        value={query}
        onChange={(e) => {
          setTyping(true);
          setQuery(e.target.value);
        }}
      />
      <button type="submit" className="gx-btn">
        Search
      </button>
      {needle && typing && !listing ? (
        <div className="gx-hits gx-glass">
          {hits.map((p) => (
            <Link key={p.id} href={productHref(baseUrl, p)} onClick={onDone}>
              <span className="gx-thumb">{p.images[0] ? <Img src={p.images[0].url} /> : null}</span>
              <span>{p.name}</span>
              <b>{formatNaira(p.priceKobo)}</b>
            </Link>
          ))}
          {hits.length === 0 ? <p>Nothing by that name yet.</p> : null}
        </div>
      ) : null}
    </form>
  );
}

/** One bar of glass that stays at the top of the page: brand, shop links, pages, search, mode and the cart. */
export default function Header({ logoUrl, currentPage, currentExtraKey }: { logoUrl: string | null; currentPage: PageKey | null; currentExtraKey?: string | null }) {
  const { baseUrl, profile, mode, toggleMode, shop, cart, openCart, design } = useGlass();
  const { subtotal } = useBag();
  const editor = useInlineEditor();
  const nav = useNav(currentPage, currentExtraKey);
  const [open, setOpen] = useState(false);
  const [sheet, setSheet] = useState<"search" | "more" | null>(null);
  const closeMenu = useCallback(() => setOpen(false), []);
  const barRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLButtonElement>(null);

  // The search and "More" sheets close on Escape (focus goes back to their button) and on a click elsewhere.
  useEffect(() => {
    if (!sheet) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setSheet(null);
      (sheet === "more" ? moreRef : searchRef).current?.focus();
    };
    const onDown = (e: PointerEvent) => {
      if (!barRef.current?.contains(e.target as Node)) setSheet(null);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [sheet]);

  const editing = !!editor?.enabled;
  const socials = (profile.socials || {}) as Record<string, unknown>;
  const saveLabel = (key: PageKey, next: string) => editor?.updateProfileField?.("socials", { ...socials, nav_labels: { ...nav.labels, [key]: next } });

  // With a live shop the bar leads with what is for sale and the pages sit under "More". In the editor
  // the pages stay in the bar so their names can be typed over.
  const cats = nav.cats.slice(0, fitting(nav.cats.map((c) => c.label)));
  const lead = nav.all && !editing ? (cats.length > 1 ? cats : [nav.all]) : [];
  const inBar = editing ? [...(nav.all ? [nav.all] : []), nav.home, ...nav.pages] : nav.all ? lead : nav.pages.slice(0, 5);
  const more = editing ? [] : nav.all ? [...(cats.length > 1 ? [nav.all] : []), ...nav.cats.filter((c) => cats.length > 1 && !cats.includes(c)), ...(nav.deals ? [nav.deals] : []), ...nav.pages] : nav.pages.slice(5);

  const link = (it: NavItem) => (
    <Link key={it.id} href={it.href} aria-current={it.active ? "page" : undefined} onClick={() => setSheet(null)}>
      {it.coreKey && editing ? <EditableText value={it.label} onCommit={(next) => saveLabel(it.coreKey!, next)} style={{ display: "inline" }} /> : it.label}
    </Link>
  );
  const logo = logoUrl ? (
    <Img src={logoUrl} alt={profile.business_name} eager />
  ) : (
    <EditableText value={profile.business_name} onCommit={(next) => editor?.updateProfileField?.("business_name", next)} style={{ display: "inline" }} />
  );
  const Cart = design.words.cart[0]!.toUpperCase() + design.words.cart.slice(1);
  const count = cart.ready ? cart.count : 0;
  const moreButton = more.length ? (
    <button ref={moreRef} type="button" className="gx-nav-more" aria-expanded={sheet === "more"} aria-controls="gx-more" onClick={() => setSheet((s) => (s === "more" ? null : "more"))}>
      More <IconChevronDown size={14} />
    </button>
  ) : null;
  const half = Math.ceil(inBar.length / 2);
  const split = design.header === "split";

  return (
    <>
      <header className="gx-header" data-layout={design.header}>
        <div ref={barRef} className={`gx-bar gx-glass-bar${design.deep?.includes("bar") ? " gx-deep" : ""}`}>
          {split ? <nav className="gx-nav" aria-label="Main">{inBar.slice(0, half).map(link)}</nav> : null}
          <Link href={`${baseUrl}/`} className="gx-brand" aria-label={`${profile.business_name} home`}>
            {logo}
          </Link>
          {split ? (
            <nav className="gx-nav gx-nav-end" aria-label="More pages">
              {inBar.slice(half).map(link)}
              {moreButton}
            </nav>
          ) : (
            <nav className="gx-nav" aria-label="Main">
              {inBar.map(link)}
              {moreButton}
            </nav>
          )}
          {design.header === "search" && shop ? <SearchBox id="gx-bar-search" onDone={() => {}} /> : null}
          <div className="gx-actions">
            {shop ? (
              <button ref={searchRef} type="button" className="gx-icon gx-search-btn" aria-label={design.words.search} aria-expanded={sheet === "search"} onClick={() => setSheet((s) => (s === "search" ? null : "search"))}>
                <IconSearch size={18} />
              </button>
            ) : null}
            <ModeToggle mode={mode} onToggle={toggleMode} className="gx-icon gx-mode" />
            {shop ? (
              <button type="button" className="gx-btn gx-cartbtn" aria-haspopup="dialog" aria-label={`Open ${design.words.cart}, ${count} ${count === 1 ? "item" : "items"}`} onClick={openCart}>
                {Cart}
                {count > 0 ? <span aria-hidden="true">{design.header === "search" ? formatNaira(subtotal) : count > 99 ? "99+" : count}</span> : null}
              </button>
            ) : null}
            <button type="button" className="gx-icon gx-burger" aria-label="Open menu" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
              <IconMenu size={20} />
            </button>
          </div>
          {sheet === "more" ? (
            <div id="gx-more" className="gx-more gx-glass">
              {more.map(link)}
            </div>
          ) : null}
          {sheet === "search" ? (
            <div className="gx-searchsheet gx-glass">
              <SearchBox id="gx-sheet-search" onDone={() => setSheet(null)} autoFocus />
            </div>
          ) : null}
        </div>
      </header>
      {open ? <MobileMenu nav={nav} onClose={closeMenu} logo={logo} toggle={<ModeToggle mode={mode} onToggle={toggleMode} className="gx-icon" />} /> : null}
    </>
  );
}
