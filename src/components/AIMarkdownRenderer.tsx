import React from 'react';

interface AIMarkdownRendererProps {
  content: string;
  compact?: boolean;
}

/**
 * Pure React inline markdown formatter (bold, italic, inline code).
 * Never uses dangerouslySetInnerHTML.
 */
function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // Matches `code`, **bold**, or *italic*
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*\n]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={`${keyPrefix}-c-${idx++}`}
          className="px-1.5 py-0.5 rounded bg-neutral-800/90 text-brand-300 font-mono text-[0.9em] border border-neutral-700/60"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={`${keyPrefix}-b-${idx++}`} className="font-semibold text-neutral-100">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={`${keyPrefix}-i-${idx++}`} className="italic text-neutral-300">
          {token.slice(1, -1)}
        </em>
      );
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

/**
 * Fast, memoized, safe Markdown renderer for Gemini 4 responses.
 * Supports headings, paragraphs, bullet lists, numbered lists, tables, and code fences.
 */
export const AIMarkdownRenderer: React.FC<AIMarkdownRendererProps> = React.memo(({ content, compact = false }) => {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const elements: React.ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      elements.push(
        <pre
          key={`code-${blockKey++}`}
          className="my-2 p-2.5 rounded-xl bg-neutral-950 border border-neutral-800 overflow-x-auto text-[11px] font-mono text-neutral-200 leading-relaxed"
        >
          <code>{codeLines.join('\n')}</code>
        </pre>
      );
      continue;
    }

    // Markdown table (header row + separator row)
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      /^\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1].trim())
    ) {
      const parseRow = (r: string) =>
        r
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((cell) => cell.trim());

      const headers = parseRow(trimmed);
      i += 2; // skip header & separator
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim().length > 0) {
        rows.push(parseRow(lines[i]));
        i++;
      }

      const tblId = blockKey++;
      elements.push(
        <div key={`tbl-${tblId}`} className="my-2 overflow-x-auto rounded-xl border border-neutral-800">
          <table className="w-full text-left border-collapse text-[11px]">
            <thead>
              <tr className="bg-neutral-950/90 border-b border-neutral-800">
                {headers.map((h, hIdx) => (
                  <th key={`th-${tblId}-${hIdx}`} className="px-2.5 py-1.5 font-semibold text-neutral-200 whitespace-nowrap">
                    {renderInline(h, `th-${tblId}-${hIdx}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-800/70">
              {rows.map((row, rIdx) => (
                <tr key={`tr-${tblId}-${rIdx}`} className="hover:bg-neutral-800/30">
                  {headers.map((_, cIdx) => (
                    <td key={`td-${tblId}-${rIdx}-${cIdx}`} className="px-2.5 py-1.5 text-neutral-300">
                      {renderInline(row[cIdx] || '', `td-${tblId}-${rIdx}-${cIdx}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Headings
    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const headingClass =
        level === 1
          ? compact
            ? 'text-sm font-bold text-neutral-100 mt-2 mb-1'
            : 'text-base font-bold text-neutral-100 mt-2.5 mb-1'
          : level === 2
            ? compact
              ? 'text-xs font-bold text-neutral-100 mt-2 mb-1'
              : 'text-sm font-bold text-neutral-100 mt-2 mb-1'
            : 'text-xs font-semibold text-brand-300 mt-1.5 mb-0.5';

      elements.push(
        <div key={`h-${blockKey++}`} className={headingClass}>
          {renderInline(headingMatch[2], `h-${blockKey}`)}
        </div>
      );
      i++;
      continue;
    }

    // Horizontal rule
    if (/^[-*_]{3,}$/.test(trimmed)) {
      elements.push(<hr key={`hr-${blockKey++}`} className="my-2 border-neutral-800" />);
      i++;
      continue;
    }

    // Bullet list
    if (/^([-*•])\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^([-*•])\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^([-*•])\s+/, ''));
        i++;
      }
      const ulId = blockKey++;
      elements.push(
        <ul key={`ul-${ulId}`} className="my-1.5 space-y-1 pl-4 list-disc marker:text-brand-400">
          {items.map((item, idx) => (
            <li key={`li-${ulId}-${idx}`} className="text-neutral-200 leading-relaxed">
              {renderInline(item, `li-${ulId}-${idx}`)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Numbered list
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+[.)]\s+/, ''));
        i++;
      }
      const olId = blockKey++;
      elements.push(
        <ol key={`ol-${olId}`} className="my-1.5 space-y-1 pl-4 list-decimal marker:text-brand-400">
          {items.map((item, idx) => (
            <li key={`oli-${olId}-${idx}`} className="text-neutral-200 leading-relaxed">
              {renderInline(item, `oli-${olId}-${idx}`)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Regular paragraph (group consecutive non-special lines)
    const paraLines: string[] = [trimmed];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trim().startsWith('```') &&
      !/^(#{1,3})\s+/.test(lines[i].trim()) &&
      !/^([-*•])\s+/.test(lines[i].trim()) &&
      !/^\d+[.)]\s+/.test(lines[i].trim()) &&
      !/^[-*_]{3,}$/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }

    const pId = blockKey++;
    elements.push(
      <p key={`p-${pId}`} className="my-1 leading-relaxed">
        {paraLines.map((pl, idx) => (
          <React.Fragment key={`pl-${pId}-${idx}`}>
            {idx > 0 && <br />}
            {renderInline(pl, `p-${pId}-${idx}`)}
          </React.Fragment>
        ))}
      </p>
    );
  }

  return <div className="space-y-1 break-words">{elements}</div>;
});

AIMarkdownRenderer.displayName = 'AIMarkdownRenderer';
