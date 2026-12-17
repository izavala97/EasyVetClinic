import { useEffect } from 'react'
import { Bold, ImagePlus, List, ListOrdered, Paperclip } from 'lucide-react'
import { Node } from '@tiptap/core'
import { EditorContent, NodeViewWrapper, ReactNodeViewRenderer, useEditor, useEditorState } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { noteDocument, noteMarkdown } from '../notes'
import { useTranslation } from '../useTranslation'
import { NoteFile, NotePhoto } from './ClinicalNotes'

export type AttachmentPicker = { mode: 'photo' | 'fileLink'; insert: (id: string, name: string) => void }

const kit = StarterKit.configure({
  blockquote: false, code: false, codeBlock: false, heading: false, hardBreak: false, horizontalRule: false,
  italic: false, strike: false, underline: false, link: false, trailingNode: false, listItem: false,
})
const item = Node.create({
  name: 'listItem', content: 'paragraph', defining: true,
  parseHTML: () => [{ tag: 'li' }], renderHTML: () => ['li', 0],
  addKeyboardShortcuts() {
    return { Enter: () => this.editor.commands.splitListItem('listItem') }
  },
})

function attachmentNode(patientId: string, mode: AttachmentPicker['mode']) {
  return Node.create({
    name: mode, group: 'inline', inline: true, atom: true,
    addAttributes: () => ({ id: {}, name: {} }),
    renderHTML: ({ node }) => ['span', {}, node.attrs.name],
    addNodeView: () => ReactNodeViewRenderer(({ node }) =>
      <NodeViewWrapper as="span">{mode === 'fileLink'
        ? <NoteFile key={node.attrs.id} patientId={patientId} id={node.attrs.id} name={node.attrs.name} />
        : <NotePhoto key={node.attrs.id} name={node.attrs.name} path={`/api/patients/${patientId}/files/${node.attrs.id}`} />
      }</NodeViewWrapper>, { as: 'span' }),
  })
}

export default function RichField({ label, value, onChange, patientId = '', onAttachment, disabled = false }: {
  label: string; value: string; onChange: (value: string) => void; patientId?: string
  onAttachment?: (picker: AttachmentPicker) => void; disabled?: boolean
}) {
  const { t } = useTranslation()
  const editor = useEditor({
    extensions: [kit, item, attachmentNode(patientId, 'photo'), attachmentNode(patientId, 'fileLink')],
    content: noteDocument(value), editable: !disabled,
    editorProps: { attributes: { role: 'textbox', 'aria-label': label, 'aria-multiline': 'true' } },
    onUpdate: ({ editor }) => onChange(noteMarkdown(editor.getJSON())),
  }, [patientId, label])
  const active = useEditorState({ editor, selector: ({ editor }) => ({
    bold: editor?.isActive('bold'), bullet: editor?.isActive('bulletList'), ordered: editor?.isActive('orderedList'),
  }) })
  useEffect(() => {
    if (!editor) return
    editor.setEditable(!disabled, false)
    if (value !== noteMarkdown(editor.getJSON())) editor.commands.setContent(noteDocument(value), { emitUpdate: false })
  }, [editor, value, disabled])
  if (!editor) return null
  const choose = (mode: AttachmentPicker['mode']) => onAttachment?.({
    mode, insert: (id, name) => {
      editor.chain().focus().insertContent({ type: mode, attrs: { id, name: name.replaceAll(']', '') } }).run()
    },
  })
  return <div className="rich-field">
    <strong>{label}</strong>
    <div className="rich-tools" role="group" aria-label={label} onMouseDown={event => event.preventDefault()}>
      <button type="button" disabled={disabled} aria-label={t("Bold")} aria-pressed={active?.bold}
        onClick={() => editor.chain().focus().toggleBold().run()}><Bold size={18} /></button>
      <button type="button" disabled={disabled} aria-label={t("Bulleted list")} aria-pressed={active?.bullet}
        onClick={() => editor.chain().focus().toggleBulletList().run()}><List size={18} /></button>
      <button type="button" disabled={disabled} aria-label={t("Numbered list")} aria-pressed={active?.ordered}
        onClick={() => editor.chain().focus().toggleOrderedList().run()}><ListOrdered size={18} /></button>
      {onAttachment && <>
        <button type="button" disabled={disabled} aria-label={t("Insert photo")} onClick={() => choose('photo')}><ImagePlus size={18} /></button>
        <button type="button" disabled={disabled} aria-label={t("Link file")} title={t("Link file")} onClick={() => choose('fileLink')}><Paperclip size={18} /></button>
      </>}
    </div>
    <EditorContent editor={editor} />
  </div>
}
