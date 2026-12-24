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

it('첫 번째 정의가 외부 주소이면 뒤의 Base64 정의만 제거한다', () => {
  const article = '![외부][photo]\n\n[photo]: https://example.org/figure.png';
  expect(stripEmbeddedImages(article + '\n[photo]: ' + image)).toBe(article);
  expect(stripEmbeddedImages('![그림][photo]\n\n[photo]: ' + image + '\n[photo]: https://example.org/a.png')).toContain('그림\n');
});

it('인용문 안의 여러 줄 HTML과 다른 줄의 접두사를 구별한다', () => {
  const quoted = '> <img\n>   src="' + image + '"\n>   alt="차트">';
  expect(stripEmbeddedImages(quoted)).toBe('> 차트');
  expect(stripEmbeddedImages('> <div>\n> <img src="' + image + '" alt="지도">\n> </div>')).toBe('> <div>\n> 지도\n> </div>');
});

it('링크와 빈 컨테이너만 남으면 저장하지 않는다', () => {
  for (const input of ['<div><img src="' + image + '"></div>', '[![](' + image + ')](https://example.org)',
    '<picture><source srcset="' + image + '"><img src="' + image + '"></picture>']) {
    expect(stripEmbeddedImages(input)).toBe('');
  }
  const mixed = '<img src="https://example.org/a" srcset="' + image + ' 1x, https://example.org/b 2x">';
  expect(stripEmbeddedImages(mixed)).toBe('<img src="https://example.org/a" srcset="https://example.org/b 2x">');
});

it('예제 속 이미지 문법과 링크를 남기고 실제 이미지의 설명은 일반 문자로 만든다', () => {
  const examples = ['    ![예제](' + image + ')', '', '> ~~~md', '> ![예제](' + image + ')', '> ~~~', '', '`` `![](' + image + ')` ``'].join('\n');
  const link = '[![그림](' + image + ' "fig (1)")](https://example.org/a)';
  expect(stripEmbeddedImages(examples + '\n\n' + link)).toBe(examples + '\n\n[그림](https://example.org/a)');
  expect(stripEmbeddedImages('<img alt="&lt;차트&gt;" src="' + image + '">')).toBe('\\<차트\\>');
});
