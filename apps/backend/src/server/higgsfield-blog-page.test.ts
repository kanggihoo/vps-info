import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { decodeHiggsfieldBinToMarkdown, extractHiggsfieldBlogMeta, isHiggsfieldBlogUrl, readHiggsfieldBlog } from './higgsfield-blog-page.ts';
import { ReaderFailure } from './original-page.ts';
import { readOriginal } from './readable-content.ts';

function createSampleBin(): Uint8Array {
  const doc = new Y.Doc();
  const root = doc.getXmlFragment('root');

  const heading = new Y.XmlText();
  heading.setAttribute('__type', 'heading');
  heading.setAttribute('__tag', 'h2');
  heading.insert(0, 'Overview');
  root.push([heading]);

  const paragraph = new Y.XmlText();
  paragraph.setAttribute('__type', 'paragraph');
  paragraph.applyDelta([
    { insert: { __type: 'text', __format: 0 } },
    { insert: 'Hello ' },
    { insert: { __type: 'text', __format: 1 } },
    { insert: 'bold' },
    { insert: { __type: 'text', __format: 16 } },
    { insert: 'code' },
    { insert: { __type: 'linebreak' } },
    { insert: 'next line' },
  ]);
  root.push([paragraph]);

  const callout = new Y.XmlText();
  callout.setAttribute('__type', 'callout');
  callout.setAttribute('__emoji', '💡');
  const calloutParagraph = new Y.XmlText();
  calloutParagraph.setAttribute('__type', 'paragraph');
  const link = new Y.XmlText();
  link.setAttribute('__type', 'link');
  link.setAttribute('__url', 'https://higgsfield.ai/mcp');
  link.insert(0, 'Higgsfield MCP');
  calloutParagraph.applyDelta([{ insert: 'See ' }, { insert: link }]);
  callout.applyDelta([{ insert: calloutParagraph }]);
  root.push([callout]);

  const quote = new Y.XmlText();
  quote.setAttribute('__type', 'quote');
  quote.insert(0, 'Plan first.');
  root.push([quote]);

  const list = new Y.XmlText();
  list.setAttribute('__type', 'list');
  list.setAttribute('__tag', 'ol');
  list.setAttribute('__start', 1);
  const itemOne = new Y.XmlText();
  itemOne.setAttribute('__type', 'listitem');
  itemOne.insert(0, 'First step');
  const itemTwo = new Y.XmlText();
  itemTwo.setAttribute('__type', 'listitem');
  itemTwo.insert(0, 'Second step');
  list.applyDelta([{ insert: itemOne }, { insert: itemTwo }]);
  root.push([list]);

  const table = new Y.XmlText();
  table.setAttribute('__type', 'table');
  const makeRow = (cells: string[]) => {
    const row = new Y.XmlText();
    row.setAttribute('__type', 'tablerow');
    row.applyDelta(
      cells.map((value) => {
        const cell = new Y.XmlText();
        cell.setAttribute('__type', 'tablecell');
        const cellParagraph = new Y.XmlText();
        cellParagraph.setAttribute('__type', 'paragraph');
        cellParagraph.insert(0, value);
        cell.applyDelta([{ insert: cellParagraph }]);
        return { insert: cell };
      }),
    );
    return row;
  };
  table.applyDelta([{ insert: makeRow(['Method', 'Credits']) }, { insert: makeRow(['Draft', '270']) }]);
  root.push([table]);

  const code = new Y.XmlText();
  code.setAttribute('__type', 'code');
  code.setAttribute('__language', 'ts');
  code.insert(0, 'const x = 1;');
  root.push([code]);

  const video = new Y.XmlElement('undefined');
  video.setAttribute('__type', 'asset-embed');
  video.setAttribute('__fileKind', 'video');
  video.setAttribute('__url', 'https://cdn.example.com/demo.mp4');
  video.setAttribute('__description', 'Draft preview');
  root.push([video]);

  const image = new Y.XmlElement('undefined');
  image.setAttribute('__type', 'asset-embed');
  image.setAttribute('__fileKind', 'image');
  image.setAttribute('__url', 'https://cdn.example.com/shot.png');
  image.setAttribute('__filename', 'shot.png');
  image.setAttribute('__description', 'Shot plan');
  root.push([image]);

  const attachment = new Y.XmlElement('undefined');
  attachment.setAttribute('__type', 'asset-embed');
  attachment.setAttribute('__fileKind', 'file');
  attachment.setAttribute('__url', 'https://cdn.example.com/skills.zip');
  attachment.setAttribute('__filename', 'skills.zip');
  root.push([attachment]);

  const promptBlock = new Y.XmlElement('undefined');
  promptBlock.setAttribute('__type', 'blog-prompt');
  promptBlock.setAttribute('__prompt', 'Generate a 16:9 rooftop scene');
  root.push([promptBlock]);

  const tabbed = new Y.XmlElement('undefined');
  tabbed.setAttribute('__type', 'blog-tabbed-prompt-results');
  tabbed.setAttribute('__title', 'Examples');
  tabbed.setAttribute(
    '__tabsJson',
    JSON.stringify([
      {
        label: 'Fight scene',
        sections: [
          {
            text: 'Planned choreography.',
            prompt: 'Shot 1: wide rooftop',
            results: [
              { alt: 'Fight clip', media: { mediaKind: 'video', url: 'https://cdn.example.com/fight.mp4' } },
              { alt: 'Key frame', media: { mediaKind: 'image', url: 'https://cdn.example.com/frame.png' } },
            ],
          },
        ],
      },
    ]),
  );
  root.push([tabbed]);

  const cta = new Y.XmlElement('undefined');
  cta.setAttribute('__type', 'blog-cta');
  cta.setAttribute('__text', 'Try it free');
  cta.setAttribute('__label', 'Open MCP');
  cta.setAttribute('__href', '/mcp');
  root.push([cta]);

  const divider = new Y.XmlElement('undefined');
  divider.setAttribute('__type', 'horizontalrule');
  root.push([divider]);

  return Y.encodeStateAsUpdate(doc);
}

const SAMPLE_POST_HTML = `<!doctype html><html><head><meta property="og:title" content="Fallback Title"></head><body><script>
$_TSR.router=($R=>$R[0]={post:{title:"How to Make Better AI Videos",contentUrl:"https://cdn.higgsfield.ai/blog/abc.bin",author:{username:"youtubeteam"}}});
</script></body></html>`;

describe('isHiggsfieldBlogUrl', () => {
  it('한국어·영어 Higgsfield 블로그 글 주소를 판별한다', () => {
    expect(isHiggsfieldBlogUrl('https://higgsfield.ai/ko/@youtubeteam/blogs/better-ai-videos')).toBe(true);
    expect(isHiggsfieldBlogUrl('https://higgsfield.ai/@youtubeteam/blogs/better-ai-videos')).toBe(true);
    expect(isHiggsfieldBlogUrl('https://higgsfield.ai/ko/community/blogs')).toBe(false);
    expect(isHiggsfieldBlogUrl('https://example.com/@user/blogs/post')).toBe(false);
  });
});

describe('extractHiggsfieldBlogMeta', () => {
  it('직렬화 스크립트에서 제목·작성자·.bin 주소를 뽑는다', () => {
    expect(extractHiggsfieldBlogMeta(SAMPLE_POST_HTML)).toEqual({
      title: 'How to Make Better AI Videos',
      byline: 'youtubeteam',
      contentUrl: 'https://cdn.higgsfield.ai/blog/abc.bin',
    });
  });
});

describe('decodeHiggsfieldBinToMarkdown', () => {
  it('Lexical-Yjs 바이너리의 텍스트·표·동영상·이미지·프롬프트·탭 블록을 Markdown으로 바꾼다', () => {
    const markdown = decodeHiggsfieldBinToMarkdown(createSampleBin());
    expect(markdown).toContain('## Overview');
    expect(markdown).toContain('Hello **bold**`code`\nnext line');
    expect(markdown).toContain('> 💡 See [Higgsfield MCP](https://higgsfield.ai/mcp)');
    expect(markdown).toContain('> Plan first.');
    expect(markdown).toContain('1. First step\n2. Second step');
    expect(markdown).toContain('| Method | Credits |\n| --- | --- |\n| Draft | 270 |');
    expect(markdown).toContain('```ts\nconst x = 1;\n```');
    expect(markdown).toContain('<video controls preload="metadata" src="https://cdn.example.com/demo.mp4"></video>');
    expect(markdown).toContain('[동영상 직접 열기](https://cdn.example.com/demo.mp4)');
    expect(markdown).toContain('![shot.png](https://cdn.example.com/shot.png)');
    expect(markdown).toContain('[skills.zip](https://cdn.example.com/skills.zip)');
    expect(markdown).toContain('```text\nGenerate a 16:9 rooftop scene\n```');
    expect(markdown).toContain('### Examples');
    expect(markdown).toContain('#### Fight scene');
    expect(markdown).toContain('<video controls preload="metadata" src="https://cdn.example.com/fight.mp4"></video>');
    expect(markdown).toContain('![Key frame](https://cdn.example.com/frame.png)');
    expect(markdown).toContain('> Try it free — [Open MCP](https://higgsfield.ai/mcp)');
    expect(markdown).toContain('---');
  });
});

describe('readHiggsfieldBlog & readOriginal', () => {
  it('readOriginal이 Higgsfield 블로그 주소를 만나면 .bin을 받아 본문을 복원한다', async () => {
    const sampleBin = createSampleBin();
    let fetchedBinUrl = '';
    const view = await readOriginal(
      'https://higgsfield.ai/ko/@youtubeteam/blogs/better-ai-videos',
      async () => ({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        html: SAMPLE_POST_HTML,
        finalUrl: 'https://higgsfield.ai/ko/@youtubeteam/blogs/better-ai-videos',
      }),
      async (url) => {
        fetchedBinUrl = url;
        return sampleBin;
      },
    );

    expect(fetchedBinUrl).toBe('https://cdn.higgsfield.ai/blog/abc.bin');
    expect(view).toMatchObject({
      title: 'How to Make Better AI Videos',
      siteName: 'Higgsfield',
      byline: 'youtubeteam',
    });
    expect(view.markdown).toContain('<video controls preload="metadata" src="https://cdn.example.com/demo.mp4"></video>');
  });

  it('.bin 주소가 없거나 손상된 바이너리면 empty ReaderFailure를 던진다', async () => {
    await expect(readHiggsfieldBlog('<html><body>no data</body></html>', async () => new Uint8Array())).rejects.toThrow(ReaderFailure);
    await expect(readHiggsfieldBlog(SAMPLE_POST_HTML, async () => new Uint8Array([255, 255, 255]))).rejects.toThrow(ReaderFailure);
  });
});
