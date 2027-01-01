import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import './studyAnswer.css';

export default function FormattedAnswer({content}:{content:string}) {
  // Keep raw markup inert and prevent remote image loads in generated answers.
  return <div className="study-answer">
    <Markdown remarkPlugins={[remarkGfm,remarkMath]}
      rehypePlugins={[[rehypeKatex,{trust:false,maxExpand:500,maxSize:12,strict:'ignore'}]]}
      components={{
        img:({alt})=><span>{alt}</span>,
        a:({children,href})=>href && /^https?:\/\//i.test(href)
          ? <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>
          : <>{children}</>,
        table:({children})=><div className="answer-scroll" tabIndex={0}><table>{children}</table></div>
      }}>{content}</Markdown>
  </div>;
}
