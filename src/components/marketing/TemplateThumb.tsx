import Image from "next/image";
import Link from "next/link";

export function TemplatePreviewImage({ templateKey }: { templateKey: string }) {
  return (
    <Image
      src={`/template-previews/${templateKey}.jpg`}
      alt=""
      width={640}
      height={480}
      sizes="(min-width: 1024px) 360px, (min-width: 640px) 33vw, 100vw"
      className="h-full w-full object-cover"
    />
  );
}

export default function TemplateThumb({ templateKey, name, category }: { templateKey: string; name: string; category: string }) {
  return (
    <Link href={`/templates/${templateKey}`} prefetch={false} className="group block">
      <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-white ring-1 ring-koi-ink/10 transition group-hover:ring-koi-deep/40">
        <TemplatePreviewImage templateKey={templateKey} />
      </div>
      <div className="mt-3 flex items-baseline justify-between gap-3">
        <span className="font-medium">{name}</span>
        <span className="text-xs text-koi-ink/60">{category}</span>
      </div>
    </Link>
  );
}
