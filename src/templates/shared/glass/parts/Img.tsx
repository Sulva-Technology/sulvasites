type Props = { src: string; alt?: string; className?: string; eager?: boolean; hidden?: boolean };

/** Shop photos come from any address the owner uses, so they are plain images. */
export default function Img({ src, alt = "", className, eager = false }: Props) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img className={className} src={src} alt={alt} loading={eager ? "eager" : "lazy"} {...(eager ? { fetchPriority: "high" as const } : {})} />;
}

/** A dot row between breadcrumb links. */
export const Slash = () => <span aria-hidden="true">/</span>;
