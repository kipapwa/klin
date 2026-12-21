import { parseMarkdown, type Inline } from "@/lib/markdown";

function Text({ parts }: { parts: Inline }) {
  return (
    <>
      {parts.map((p, i) => (p.bold ? <strong key={i}>{p.text}</strong> : <span key={i}>{p.text}</span>))}
    </>
  );
}

/** Markdown simples desenhado como elementos React (sem HTML cru). Tabelas rolam para o lado. */
export function Markdown({ source }: { source: string }) {
  const blocks = parseMarkdown(source);
  return (
    <div className="flex flex-col gap-3 text-sm leading-relaxed">
      {blocks.map((b, i) => {
        if (b.type === "h") {
          const cls = b.level === 1 ? "text-lg font-semibold" : b.level === 2 ? "text-base font-semibold" : "text-sm font-semibold";
          return (
            <p key={i} role="heading" aria-level={b.level + 2} className={`${cls} mt-1`}>
              <Text parts={b.text} />
            </p>
          );
        }
        if (b.type === "p") {
          return (
            <p key={i} className="break-words">
              <Text parts={b.text} />
            </p>
          );
        }
        if (b.type === "hr") return <hr key={i} className="border-zinc-200 dark:border-zinc-800" />;
        if (b.type === "ul" || b.type === "ol") {
          const List = b.type;
          return (
            <List key={i} className={`${b.type === "ul" ? "list-disc" : "list-decimal"} flex flex-col gap-1 pl-5`}>
              {b.items.map((it, j) => (
                <li key={j} className="break-words">
                  <Text parts={it} />
                </li>
              ))}
            </List>
          );
        }
        return (
          <div key={i} className="pode-zoom -mx-1 overflow-x-auto px-1">
            <table className="w-full min-w-max border-collapse text-left text-[13px]">
              <thead>
                <tr>
                  {b.head.map((c, j) => (
                    <th key={j} className="border-b border-zinc-300 px-2 py-1.5 font-semibold dark:border-zinc-700">
                      <Text parts={c} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {b.rows.map((r, j) => (
                  <tr key={j} className="odd:bg-zinc-50 dark:odd:bg-zinc-800/50">
                    {r.map((c, k) => (
                      <td key={k} className="border-b border-zinc-100 px-2 py-1.5 align-top dark:border-zinc-800">
                        <Text parts={c} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
}
