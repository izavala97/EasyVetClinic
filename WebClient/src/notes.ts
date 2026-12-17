import type { JSONContent } from '@tiptap/core'

export function noteBlocks(text: string) {
  const blocks: { kind: 'line' | 'ol' | 'ul'; lines: string[]; start: number }[] = []
  for (const line of text.split(/\r?\n/)) {
    const match = /^(?:[-*]|(\d{1,9})\.)\s+(.*)$/.exec(line)
    const kind = !match ? 'line' : match[1] ? 'ol' : 'ul'
    const previous = blocks.at(-1)
    if (match && previous?.kind === kind) previous.lines.push(match[2])
    else blocks.push({ kind, lines: [match?.[2] ?? line], start: Number(match?.[1] ?? 1) })
  }
  return blocks
}

export function noteTokens(line: string) {
  return line.split(/((?:!\[[^\]\n]*\]\(photo:|\[[^\]\n]+\]\(file:)[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\)|\*\*[^*\n]+\*\*)/gi)
    .map((text, index) => {
      if (index % 2 === 0) return { text }
      if (text.startsWith('**')) return { text: text.slice(2, -2), bold: true }
      if (text.startsWith('[')) return { text: text.slice(1, text.indexOf(']')), file: text.slice(-37, -1) }
      return { text: text.slice(2, text.indexOf(']')), photo: text.slice(-37, -1) }
    })
}

export function noteSummary(text: string) {
  return noteBlocks(text).flatMap(block => block.lines.map(line => noteTokens(line).map(token => token.text).join(''))).join(' ')
}

export function noteDocument(text: string): JSONContent {
  function paragraph(line: string): JSONContent {
    return { type: 'paragraph', content: noteTokens(line).filter(token => token.text || token.photo).map(token =>
      token.photo ? { type: 'photo', attrs: { id: token.photo, name: token.text } }
        : token.file ? { type: 'fileLink', attrs: { id: token.file, name: token.text } }
        : { type: 'text', text: token.text, marks: token.bold ? [{ type: 'bold' }] : [] }) }
  }
  return { type: 'doc', content: noteBlocks(text).map(block => block.kind === 'line' ? paragraph(block.lines[0]) : {
    type: block.kind === 'ol' ? 'orderedList' : 'bulletList', attrs: { start: block.start },
    content: block.lines.map(line => ({ type: 'listItem', content: [paragraph(line)] })),
  }) }
}

export function noteMarkdown(node: JSONContent): string {
  if (node.type === 'photo') return `![${node.attrs?.name}](photo:${node.attrs?.id})`
  if (node.type === 'fileLink') return `[${node.attrs?.name}](file:${node.attrs?.id})`
  if (node.type === 'text') return node.marks?.some(mark => mark.type === 'bold') ? `**${node.text}**` : node.text ?? ''
  const children = node.content?.map(noteMarkdown) ?? []
  if (node.type === 'orderedList') return children.map((line, i) => `${Number(node.attrs?.start ?? 1) + i}. ${line}`).join('\n')
  if (node.type === 'bulletList') return children.map(line => `- ${line}`).join('\n')
  return children.join(node.type === 'paragraph' ? '' : '\n')
}
