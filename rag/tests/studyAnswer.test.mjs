import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

const server=await createServer({configFile:false,esbuild:{jsx:'automatic'},server:{middlewareMode:true,hmr:false,watch:null}});
after(()=>server.close());
const {default:Answer}=await server.ssrLoadModule('/src/components/FormattedAnswer.tsx');
const render=content=>renderToStaticMarkup(createElement(Answer,{content}));

test('DSA revision headings, nested bullets, numbered steps, arrows and asymptotic notation',()=>{
  const html=render(String.raw`### **Main Concepts**

#### **1. Introduction to Data Structures**
* **Elementary Data Organization**
  $$\text{Bit} \rightarrow \text{Byte} \rightarrow \text{Field}$$
* **Types**
  * **Linear** arrays

1. **Insertion** adding an element
2. **Deletion** removing an element

Best case $\Omega(1)$, average $\Theta(n)$, worst $O(n)$.`);
  assert.match(html,/<h3><strong>Main Concepts<\/strong><\/h3>/);
  assert.match(html,/<h4>/);
  assert.equal(html.match(/<ul>/g)?.length,2);
  assert.match(html,/<ol>/);
  assert.equal(html.match(/class="katex"/g)?.length,4);
  assert.match(html,/→/);assert.match(html,/Ω/);assert.match(html,/Θ/);
  assert.doesNotMatch(html,/katex-error|###|\*\*/);
});
test('GFM table, fenced code and incomplete formulas stay readable',()=>{
  const html=render('|A|B|\n|-|-|\n|1|2|\n\n~~~js\nx ** 2\n~~~\n\n$\\unknowncommand$');
  assert.match(html,/<table>/);assert.match(html,/x \*\* 2/);assert.match(html,/unknowncommand/);
});
test('raw HTML, remote images and unsafe links stay inert',()=>{
  const html=render('<script>alert(1)</script>\n\n![external](https://example.org/img) [click](javascript:alert) $\\includegraphics{https://example.org/img}$');
  assert.doesNotMatch(html,/<script|<img|href="javascript:|src="/i);
});
