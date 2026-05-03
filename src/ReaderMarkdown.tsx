import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/** Render Gemini Markdown fields (study guide, listening tips, etc.). */
export function ReaderMarkdown(props: { source: string }) {
  const { source } = props;
  if (!source.trim()) return <p className="modal-meta">—</p>;
  return (
    <div className="reader-md">
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{source}</ReactMarkdown>
    </div>
  );
}
