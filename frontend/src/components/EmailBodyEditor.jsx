// EmailBodyEditor.jsx
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Link from "@tiptap/extension-link";
import Underline from "@tiptap/extension-underline";
import TextAlign from "@tiptap/extension-text-align";
import { useEffect } from "react";

export default function EmailBodyEditor({ value, onChange, placeholder }) {
  const editor = useEditor({
    content: value || "",
    extensions: [
      StarterKit,
      Underline,
      Link.configure({ openOnClick: true }),
      TextAlign.configure({ types: ["heading", "paragraph"] }),
    ],
    editorProps: {
      attributes: {
        class:
          "prose prose-invert max-w-none bg-[#0e1629] text-slate-100 border border-[#2a3b5f] rounded-[10px] p-3 min-h-[160px] focus:outline-none",
      },
    },
    onUpdate({ editor }) {
      onChange?.(editor.getHTML());
    },
  });

  // placeholder simple
  useEffect(() => {
    if (!editor || value === editor.getHTML()) return;
    editor.commands.setContent(value || "", false);
  }, [value, editor]);

  return (
    <div>
      {/* toolbar mínima */}
      <div className="flex flex-wrap gap-2 mb-2 text-sm">
        <button onMouseDown={e=>e.preventDefault()} onClick={()=>editor?.chain().focus().toggleBold().run()} className="btn btn-muted">B</button>
        <button onMouseDown={e=>e.preventDefault()} onClick={()=>editor?.chain().focus().toggleItalic().run()} className="btn btn-muted">I</button>
        <button onMouseDown={e=>e.preventDefault()} onClick={()=>editor?.chain().focus().toggleUnderline().run()} className="btn btn-muted">U</button>
        <button onMouseDown={e=>e.preventDefault()} onClick={()=>editor?.chain().focus().toggleStrike().run()} className="btn btn-muted">S</button>
        <button onMouseDown={e=>e.preventDefault()} onClick={()=>editor?.chain().focus().toggleBulletList().run()} className="btn btn-muted">• Lista</button>
        <button onMouseDown={e=>e.preventDefault()} onClick={()=>editor?.chain().focus().toggleOrderedList().run()} className="btn btn-muted">1. Lista</button>
        <button onMouseDown={e=>e.preventDefault()} onClick={()=>editor?.chain().focus().setTextAlign("left").run()} className="btn btn-muted">⟸</button>
        <button onMouseDown={e=>e.preventDefault()} onClick={()=>editor?.chain().focus().setTextAlign("center").run()} className="btn btn-muted">≡</button>
        <button onMouseDown={e=>e.preventDefault()} onClick={()=>editor?.chain().focus().setTextAlign("right").run()} className="btn btn-muted">⟹</button>
      </div>
      <EditorContent editor={editor} />
      {!value && !editor?.getText() && (
        <div className="text-xs text-slate-400 mt-1">{placeholder}</div>
      )}
    </div>
  );
}
