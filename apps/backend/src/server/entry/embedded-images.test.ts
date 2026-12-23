/** 이미지 제거가 일반 이미지, 코드 예시, 본문 서식에 영향을 주지 않는지 검사한다. */
import { expect, it } from 'vitest';
import { stripEmbeddedImages } from './embedded-images.ts';

const image = 'data:image/png;base64,AA==';

it('Markdown, HTML과 참조형 이미지의 대체 텍스트를 남긴다', () => {
  const html = '<img alt="흐름도" src="DATA:image/svg+xml;charset=utf-8;base64,AAAA">';
  const remote = '![외부](https://example.org/fig_(2).png)';
  const text = `![표](${image} "제목")와 ${html}\n\n${remote}\n\n![설명][id]\n\n[id]: ${image}`;
  expect(stripEmbeddedImages(text)).toBe(`표와 흐름도\n\n${remote}\n\n설명`);
});

it('코드와 외부 참조, Base64가 아닌 이미지 및 공백을 그대로 유지한다', () => {
  const text = [
    '`![](' + image + ')`', '', '~~~html', '<img src="' + image + '">', '~~~', '',
    '![외부][id]', '', '[id]: https://example.org/fig.png', '', '![](data:image/svg+xml,svg)', '',
  ].join('\n');
  expect(stripEmbeddedImages(text)).toBe(text);
});

it('같은 HTML 블록의 외부 이미지와 이미지가 아닌 데이터는 보존한다', () => {
  const other = '<img src="https://example.org/path"><img src="data:text/plain;base64,YQ==">';
  const html = `<div><img src="${image}">${other}</div>`;
  expect(stripEmbeddedImages(html)).toBe(`<div>${other}</div>`);
});
