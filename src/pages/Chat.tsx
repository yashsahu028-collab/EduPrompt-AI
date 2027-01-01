import StudyAnswer from '../components/StudyAnswer';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  Bot,
  Plus,
  Send,
  Sparkles,
  Paperclip,
  ChevronDown,
  MessageCircle,
  RefreshCw,
  FileText,
} from 'lucide-react';

import { Notice } from '../components/ui';
import { useDocuments } from './Documents';
import { useAuth } from './AuthContext';
import { supabase } from '../lib/supabase';
import { askStudyChat, ragPreviewEnabled, fastChatEnabled } from '../lib/ai';
import { fastStages } from '../lib/fastChat';
import type { FastStage } from '../lib/fastChat';
import { restoreMessages } from '../lib/ragChat';
import type { ChatMessage as Message } from '../lib/ragChat';
import './rag-chat.css';

type Conversation = {
  id: string;
  title: string | null;
  messages: Message[] | null;
  created_at: string | null;
  updated_at: string | null;
};

const prompts = [
  'Explain a difficult concept in simple terms',
  'Create a study plan for this chapter',
  'What are the key takeaways?',
  'Give me an example to understand this topic',
];

function getTitle(question: string) {
  const clean = question.trim().replace(/\s+/g, ' ');
  return clean.length > 55 ? `${clean.slice(0, 52)}...` : clean || 'New Chat';
}

export default function Chat() {
  const location = useLocation();
  const { docs, loading: loadingDocuments } = useDocuments();
  const { user } = useAuth();

  const [text, setText] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [selected, setSelected] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [saveNotice, setSaveNotice] = useState('');
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const handledLocation = useRef<string | null>(null);
  const activeRequest = useRef<AbortController | null>(null);
  const [streamText, setStreamText] = useState('');
  const [stage, setStage] = useState<FastStage>('authenticating');
  const [timing, setTiming] = useState<{totalMs:number;firstTextMs:number|null}|null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => () => { activeRequest.current?.abort(); }, [user?.id]);
  useEffect(() => {
    if (fastChatEnabled && loading) bottom.current?.scrollIntoView({block:'nearest'});
  }, [streamText, messages, loading]);


  const loadConversations = useCallback(async () => {
    if (!supabase || !user) {
      setConversations([]);
      setLoadingHistory(false);
      return;
    }

    setLoadingHistory(true);

    const { data, error: loadError } = await supabase
      .from('chat_history')
      .select('id,title,messages,created_at,updated_at')
      .eq('user_id', user.id)
      .order('updated_at', { ascending: false })
      .limit(30);

    if (loadError) {
      setError(`Could not load previous chats: ${loadError.message}`);
    } else {
      setConversations((data ?? []) as Conversation[]);
    }

    setLoadingHistory(false);
  }, [user?.id]);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    if (loadingHistory || loading || handledLocation.current === location.key) return;
    const state = location.state as { conversationId?: string; documentId?: string } | null;
    handledLocation.current = location.key;
    if (state?.conversationId) {
      const conversation = conversations.find(item => item.id === state.conversationId);
      if (conversation) openConversation(conversation);
    } else if (state?.documentId) {
      newConversation();
      setSelected(state.documentId);
    }
  }, [location.key, location.state, loadingHistory, loading, conversations]);

  useEffect(() => {
    if (!loadingDocuments && selected && !docs.some(doc => doc.id === selected)) setSelected('');
  }, [docs, loadingDocuments, selected]);

  async function saveConversation(nextMessages: Message[], conversationId: string | null, title: string) {
    if (!supabase || !user) {
      setSaveNotice('Sign in to save conversations to your account.');
      return conversationId;
    }

    const now = new Date().toISOString();

    if (conversationId) {
      const { error: updateError } = await supabase
        .from('chat_history')
        .update({
          title,
          messages: nextMessages,
          updated_at: now,
        })
        .eq('id', conversationId)
        .eq('user_id', user.id);

      if (updateError) {
        setSaveNotice(`Chat response received, but saving failed: ${updateError.message}`);
        return conversationId;
      }

      setSaveNotice('Conversation saved to your account.');
      return conversationId;
    }

    const { data, error: insertError } = await supabase
      .from('chat_history')
      .insert({
        user_id: user.id,
        title,
        messages: nextMessages,
        updated_at: now,
      })
      .select('id,title,messages,created_at,updated_at')
      .single();

    if (insertError || !data) {
      setSaveNotice(`Chat response received, but saving failed: ${insertError?.message ?? 'Unknown database error'}`);
      return null;
    }

    setActiveConversationId(data.id);
    setSaveNotice('Conversation saved to your account.');
    setConversations(previous => [data as Conversation, ...previous]);
    return data.id;
  }

  async function send() {
    const question = text.trim();

    if (!question || loading || activeRequest.current) return;

    if (ragPreviewEnabled && question.length > 2000) {
      setError('Please enter a question of up to 2,000 characters.');
      return;
    }
    const documentId = selected || null;
    const userMessage: Message = { role: 'user', content: question, documentId };
    const nextUserMessages = [...messages, userMessage];

    setText('');
    setError('');
    setSaveNotice('');
    setMessages(nextUserMessages);
    setLoading(true);
    setStage('authenticating');
    setStreamText('');
    setTiming(null);
    const controller = new AbortController();
    activeRequest.current = controller;
    let frame = 0;
    let buffered = '';

    const title = activeConversationId
      ? conversations.find(item => item.id === activeConversationId)?.title || getTitle(question)
      : getTitle(question);

    try {
      const reply = await askStudyChat(question, documentId, messages, {
        signal:controller.signal,
        onStage:next=>{if(!controller.signal.aborted)setStage(next);},
        onDelta: delta => {
          if (controller.signal.aborted) return;
          buffered += delta;
          if (!frame) frame = requestAnimationFrame(() => {
            frame = 0;
            if (!controller.signal.aborted) setStreamText(buffered);
          });
        },
        onTiming:next=>{if(!controller.signal.aborted)setTiming(next);},
      });
      if(controller.signal.aborted) throw new Error('AI request cancelled.');
      cancelAnimationFrame(frame);
      setStreamText('');
      setStage('saving');
      const nextMessages: Message[] = [
        ...nextUserMessages,
        { role: 'assistant', content: reply.answer, documentId, mode: reply.mode,
          status: reply.status, citations: reply.citations, fallback: reply.fallback },
      ];

      setMessages(nextMessages);
      const savedId = await saveConversation(nextMessages, activeConversationId, title);

      if (savedId && activeConversationId) {
        setConversations(previous =>
          previous.map(item =>
            item.id === savedId
              ? { ...item, title, messages: nextMessages, updated_at: new Date().toISOString() }
              : item
          )
        );
      }
    } catch (err) {
      cancelAnimationFrame(frame);
      setStreamText('');
      setTiming(null);
      setMessages(messages);
      setText(question);
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to get an AI response. Please try again.'
      );
    } finally {
      activeRequest.current = null;
      setLoading(false);
    }
  }

  function newConversation() {
    if (loading) return;
    setActiveConversationId(null);
    setMessages([]);
    setTiming(null);
    setError('');
    setSaveNotice('');
    setText('');
  }

  function openConversation(conversation: Conversation) {
    if (loading) return;
    setActiveConversationId(conversation.id);
    const restored = restoreMessages(conversation.messages);
    setMessages(restored);
    setTiming(null);
    setSelected(restored[restored.length - 1]?.documentId || '');
    setError('');
    setSaveNotice('');
    setText('');
  }

  return (
    <div className="chat-page">
      <aside className="chat-history">
        <div className="chat-history-head">
          <b>Conversations</b>
          <button
            className="icon-btn"
            onClick={() => void loadConversations()}
            disabled={loadingHistory || loading}
            type="button"
            title="Refresh conversations"
          >
            <RefreshCw size={16} />
          </button>
        </div>

        <button
          className="new-chat"
          onClick={newConversation}
          disabled={loading}
          type="button"
        >
          <Plus size={16} /> New conversation
        </button>

        <div className="history-label">RECENT</div>

        <div className="chat-history-list">
          {loadingHistory ? (
            <div className="chat-history-empty">Loading conversations...</div>
          ) : conversations.length ? (
            conversations.map(conversation => (
              <button
                key={conversation.id}
                type="button"
                className={`chat-history-item ${activeConversationId === conversation.id ? 'active' : ''}`}
                onClick={() => openConversation(conversation)}
                disabled={loading}
                title={conversation.title || 'AI study conversation'}
              >
                <MessageCircle size={15} />
                <span>{conversation.title || 'AI study conversation'}</span>
              </button>
            ))
          ) : (
            <div className="chat-history-empty">Your conversations will appear here.</div>
          )}
        </div>

        <div className="chat-history-foot">
          {user
            ? 'Your conversations are saved privately to your account.'
            : 'Sign in to save your conversations.'}
        </div>
      </aside>

      <section className="chat-main">
        <div className="chat-toolbar">
          <div>
            <b>AI Study Chat</b>
            <span>
              <i />
              {loading ? 'Gemini is thinking...' : ragPreviewEnabled && selected ? 'PDF retrieval preview' : 'Ready for your questions'}
            </span>
          </div>

          <label className="doc-select">
            <span>Using</span>
            <select
              value={selected}
              onChange={event => setSelected(event.target.value)}
              disabled={loading}
            >
              <option value="">No document selected</option>
              {docs.map(document => (
                <option key={document.id} value={document.id}>
                  {document.name}
                </option>
              ))}
            </select>
            <ChevronDown size={14} />
          </label>
        </div>

        <div className="chat-content">
          {messages.length === 0 ? (
            <div className="chat-welcome">
              <div className="chat-welcome-icon">
                <Sparkles size={25} />
              </div>
              <div className="eyebrow">YOUR AI STUDY PARTNER</div>
              <h1>
                What are we learning
                <br />
                <span>today?</span>
              </h1>
              <p>
                Ask a question, explore a concept, or get help with your study material.
              </p>
              <div className="prompt-grid">
                {prompts.map(prompt => (
                  <button
                    key={prompt}
                    onClick={() => setText(prompt)}
                    type="button"
                  >
                    {prompt}
                    <span>↗</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="message-list">
              {messages.map((message, index) => (
                <div
                  className={`message ${message.role === 'user' ? 'user' : 'assistant'}`}
                  key={`${index}-${message.role}`}
                >
                  <div className="message-avatar">
                    {message.role === 'user' ? 'YS' : <Bot size={17} />}
                  </div>
                  <div className="message-bubble">
                    {message.role === 'assistant' && ragPreviewEnabled && message.mode === 'rag' && (
                      <div className="rag-mode-label">
                        {message.status === 'answered' ? 'PDF sources' : 'Insufficient PDF evidence'}
                      </div>
                    )}
                    {message.role === 'assistant' && ragPreviewEnabled && message.fallback === 'not_indexed' && (
                      <div className="rag-mode-label rag-mode-fallback">Full PDF mode · Index not ready</div>
                    )}
                    <div className="rag-message-text">{message.role === 'assistant' ? <StudyAnswer content={message.content}/> : message.content}</div>
                    {message.role === 'assistant' && !!message.citations?.length && (
                      <details className="rag-sources">
                        <summary><FileText size={15} /> {message.citations.length} PDF source{message.citations.length === 1 ? '' : 's'}</summary>
                        <ul>
                          {message.citations.map((source, sourceIndex) => (
                            <li key={`${source.chunkIndex}-${sourceIndex}`}>
                              <strong>Page {source.page} · {source.fileName}</strong>
                              <blockquote>{source.excerpt}</blockquote>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>
                </div>
              ))}

              {loading && (
                <div className="message assistant">
                  <div className="message-avatar"><Bot size={17} /></div>
                  <div className="message-bubble">
                    <div className="rag-message-text" role={streamText ? undefined : "status"}>{fastChatEnabled ? (streamText || fastStages[stage]) : 'Reading your question and preparing an answer...'}</div>
                    {fastChatEnabled && stage!=='saving' && <button className="btn btn-secondary" type="button" onClick={()=>activeRequest.current?.abort()} title="Cancel response" aria-label="Cancel response">Stop</button>}
                  </div>
                </div>
              )}
              <div ref={bottom} />
            </div>
          )}
        </div>

        <div className="chat-composer-wrap">
          {error && <Notice>{error}</Notice>}
          {saveNotice && <Notice>{saveNotice}</Notice>}
          {fastChatEnabled && timing && !loading && <p className="composer-foot">Response {(timing.totalMs/1000).toFixed(1)}s · First text {timing.firstTextMs===null?'—':(timing.firstTextMs/1000).toFixed(1)+'s'}</p>}

          {selected && (
            <p className="composer-foot">
              {ragPreviewEnabled ? 'Indexed PDFs use relevant excerpts and page citations. Unindexed PDFs use the existing full-PDF mode.' : 'Questions will be answered using your selected PDF as the primary source.'}
            </p>
          )}

          <div className="chat-composer">
            <button
              className="icon-btn"
              title="Choose a document from the dropdown above"
              type="button"
            >
              <Paperclip size={18} />
            </button>

            <textarea
              value={text}
              onChange={event => setText(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  void send();
                }
              }}
              placeholder="Ask anything about your study material..."
              rows={1}
              maxLength={ragPreviewEnabled ? 2000 : undefined}
              disabled={loading}
            />

            <button
              className="send-btn"
              onClick={() => void send()}
              disabled={!text.trim() || loading}
              aria-label="Send message"
              type="button"
            >
              <Send size={17} />
            </button>
          </div>

          <div className="composer-foot">
            AI-generated content should be checked against your course materials.
          </div>
        </div>
      </section>
    </div>
  );
}
