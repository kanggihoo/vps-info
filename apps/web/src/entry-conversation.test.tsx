// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiClient } from './api-client.ts';
import { EntryConversation } from './entry-conversation.tsx';

const choice = { engine: 'anthropic', model: 'sonnet' } as const;

function renderConversation() {
  const loadOriginal = vi.fn(async () => '원문 본문');
  render(<EntryConversation entryId={7} choice={choice} choiceTitle="Claude · Sonnet" loadOriginal={loadOriginal} />);
  return loadOriginal;
}

const questionInput = () => screen.getByRole('textbox', { name: '질문' }) as HTMLTextAreaElement;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('EntryConversation', () => {
  it('첫 질문에만 원문 본문을 보내고, 다음 질문은 받은 대화를 이어 간다', async () => {
    const sendConversationTurn = vi.spyOn(apiClient, 'sendConversationTurn')
      .mockResolvedValueOnce({ sessionId: 'session-1', answer: '첫 번째 답' })
      .mockResolvedValueOnce({ sessionId: 'session-1', answer: '두 번째 답' });
    const loadOriginal = renderConversation();

    await userEvent.type(questionInput(), '무슨 글이야?{Enter}');
    await screen.findByText('첫 번째 답');
    await userEvent.type(questionInput(), '더 알려 줘{Enter}');
    await screen.findByText('두 번째 답');

    expect(sendConversationTurn.mock.calls).toEqual([
      [7, { question: '무슨 글이야?', sessionId: null, ...choice, original: '원문 본문' }],
      [7, { question: '더 알려 줘', sessionId: 'session-1', ...choice, original: null }],
    ]);
    expect(loadOriginal).toHaveBeenCalledTimes(1);
  });

  it('이어 가던 대화가 사라졌으면 원문을 담아 새 대화로 한 번 다시 묻고 그 사실을 알린다', async () => {
    const sendConversationTurn = vi.spyOn(apiClient, 'sendConversationTurn')
      .mockResolvedValueOnce({ sessionId: 'session-1', answer: '첫 번째 답' })
      .mockRejectedValueOnce(new ApiError('expired', 410, 'conversation-expired'))
      .mockResolvedValueOnce({ sessionId: 'session-2', answer: '새 대화의 답' });
    renderConversation();
    await userEvent.type(questionInput(), '무슨 글이야?{Enter}');
    await screen.findByText('첫 번째 답');

    await userEvent.type(questionInput(), '더 알려 줘{Enter}');

    expect(await screen.findByText('새 대화의 답')).toBeTruthy();
    expect(screen.getByText('대화가 끊겨 이 질문부터 새 대화로 물었습니다.')).toBeTruthy();
    expect(sendConversationTurn).toHaveBeenCalledTimes(3);
    expect(sendConversationTurn).toHaveBeenLastCalledWith(7, { question: '더 알려 줘', sessionId: null, ...choice, original: '원문 본문' });
  });

  it('실패하면 이유를 보이고, 다시 시도하면 같은 질문을 다시 보낸다', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const sendConversationTurn = vi.spyOn(apiClient, 'sendConversationTurn')
      .mockRejectedValueOnce(new ApiError('timeout', 504, 'llm-timeout'))
      .mockResolvedValueOnce({ sessionId: 'session-1', answer: '늦은 답' });
    renderConversation();
    await userEvent.type(questionInput(), '무슨 글이야?{Enter}');
    expect((await screen.findByRole('alert')).textContent).toBe('답을 제때 받지 못했습니다. 다시 시도하세요.');

    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }));

    expect(await screen.findByText('늦은 답')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(sendConversationTurn.mock.calls.map(([, turn]) => turn.question)).toEqual(['무슨 글이야?', '무슨 글이야?']);
  });

  it('한글을 조합하는 중의 Enter와 Shift+Enter는 보내지 않는다', async () => {
    const sendConversationTurn = vi.spyOn(apiClient, 'sendConversationTurn').mockResolvedValue({ sessionId: 'session-1', answer: '답' });
    renderConversation();
    await userEvent.type(questionInput(), '질문');

    fireEvent.keyDown(questionInput(), { key: 'Enter', isComposing: true });
    fireEvent.keyDown(questionInput(), { key: 'Enter', shiftKey: true });

    expect(questionInput().value).toBe('질문');
    expect(sendConversationTurn).not.toHaveBeenCalled();
  });
});
