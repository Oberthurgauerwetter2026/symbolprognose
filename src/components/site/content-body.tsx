import { Link } from '@tanstack/react-router';
import { parseBody, type Inline } from '@/lib/site-content';

function InlineText({ parts }: { parts: Inline[] }) {
  return <>{parts.map((part, index) => {
    const text = part.bold ? <strong className="font-semibold text-foreground">{part.text}</strong> : part.text;
    if (!part.href) return <span key={index}>{text}</span>;
    return part.href.startsWith('/')
      ? <Link key={index} to={part.href} className="underline underline-offset-4">{text}</Link>
      : <a key={index} href={part.href} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">{text}</a>;
  })}</>;
}

/** Zeigt einen Rubrikentext (Artikel, Impressum) im einfachen Textformat der Redaktion. */
export function ContentBody({ body }: { body: string }) {
  return <div className="space-y-5 text-[1.0625rem] leading-relaxed">
    {parseBody(body).map((block, index) => {
      if (block.type === 'heading') return <h2 key={index} className="pt-4 font-display text-xl font-semibold leading-snug">{block.text}</h2>;
      if (block.type === 'list') return <ul key={index} className="list-disc space-y-1.5 pl-5 marker:text-accent">{block.items.map((item, i) => <li key={i}><InlineText parts={item} /></li>)}</ul>;
      if (block.type === 'paragraph') return <p key={index}>{block.lines.map((line, i) => <span key={i}>{i > 0 && <br />}<InlineText parts={line} /></span>)}</p>;
      return <div key={index} className={block.items.length > 1 ? 'grid gap-4 py-2 sm:grid-cols-2' : 'py-2'}>
        {block.items.map((item) => <figure key={item.url} className="min-w-0">
          {item.video
            ? <video controls preload="none" playsInline className="aspect-video w-full rounded-md bg-card" src={item.url} />
            : <a href={item.url} target="_blank" rel="noopener noreferrer" aria-label={item.caption ? `${item.caption} – gross ansehen` : 'Abbildung gross ansehen'}><img src={item.url} alt={item.caption} loading="lazy" className="w-full rounded-md bg-card" /></a>}
          {item.caption && <figcaption className="mt-2 text-sm text-muted-foreground">{item.caption}</figcaption>}
        </figure>)}
      </div>;
    })}
  </div>;
}
