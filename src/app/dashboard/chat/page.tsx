'use client';

import { useState, useRef, useEffect } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  Sparkles,
  User,
  Bot,
  Trash2,
  ChevronLeft,
  Zap,
} from 'lucide-react';
import { cn } from '@/lib/utils/formatters';
import AIDisclosure from '@/lib/legal/components/AIDisclosure';
import ChatSidebar from './ChatSidebar';
import ChatInput from './ChatInput';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
}

interface ConversationItem {
  id: string;
  title: string;
  lastMessage: string;
  date: string;
  messageCount: number;
}

const SUGGESTED_QUESTIONS = [
  'Comment fonctionne un indicateur RSI ?',
  'Quels sont les principaux risques des crypto-actifs ?',
  'Explique le DCA à titre pédagogique',
  'Quelle différence entre volatilité et liquidité ?',
];

export default function ChatPage() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [activeConv, setActiveConv] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [questionsUsed, setQuestionsUsed] = useState<number | null>(null);
  const [questionsLimit, setQuestionsLimit] = useState<number | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  const reduceMotion = useReducedMotion();
  useEffect(() => () => { requestRef.current?.abort(); requestRef.current = null; }, []);
  const [conversations, _setConversations] = useState<ConversationItem[]>([]);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView?.({ behavior: reduceMotion ? 'instant' : 'smooth' });
  }, [messages, reduceMotion]);

  const formatTime = (d: Date) =>
    d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

  const handleSend = async () => {
    if (!input.trim() || requestRef.current) return;
    const text = input.trim();
    const controller = new AbortController();
    requestRef.current = controller;
    const timer = setTimeout(() => controller.abort(), 45_000);
    setLoading(true);
    setSendError(null);
    setQuestionsUsed(null); setQuestionsLimit(null);
    try {
      const res = await fetch('/api/chat', { method: 'POST', signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text, conversationId: activeConv ?? undefined }) });
      if (requestRef.current !== controller) return;
      if (!res.ok) {
        if (res.status === 429) {
          const limits = await res.json().catch(() => null);
          if (requestRef.current !== controller) return;
          if (Number.isSafeInteger(limits?.used) && limits.used >= 0 && Number.isSafeInteger(limits?.limit) && limits.limit > 0) {
            setQuestionsUsed(limits.used); setQuestionsLimit(limits.limit);
          }
        }
        throw new Error(res.status === 401 ? 'Session expirée. Reconnecte-toi.' : res.status === 403 ? 'Accès refusé.' : res.status === 429 ? 'Limite atteinte. Patiente avant de réessayer.' : 'Assistant indisponible. Aucune réponse confirmée.');
      }
      const data = await res.json();
      if (typeof data?.response !== 'string' || !data.response.trim() || typeof data.conversationId !== 'string'
        || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.conversationId)
        || (activeConv && data.conversationId !== activeConv)) throw new Error('Réponse non vérifiable.');
      if (requestRef.current !== controller) return;
      setActiveConv(data.conversationId);
      const stamp = formatTime(new Date());
      setMessages((previous) => [...previous,
        { id: crypto.randomUUID(), role: 'user', content: text, timestamp: stamp },
        { id: crypto.randomUUID(), role: 'assistant', content: data.response, timestamp: stamp }]);
      setInput((current) => current.trim() === text ? '' : current);
    } catch (err) {
      if (requestRef.current !== controller) return;
      setSendError((err instanceof Error && !controller.signal.aborted ? err.message : 'Connexion interrompue ou délai dépassé.') + ' Ton texte est conservé. Aucun renvoi automatique ; une demande interrompue peut avoir été reçue.');
    } finally {
      clearTimeout(timer);
      if (requestRef.current === controller) { requestRef.current = null; setLoading(false); }
    }
  };

  const newConversation = () => {
    requestRef.current?.abort(); requestRef.current = null;
    setLoading(false); setMessages([]); setActiveConv(null); setSendError(null);
  };

  const handleSuggestedQuestion = (question: string) => {
    setInput(question);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <div className="flex h-[calc(100dvh-8rem)] min-h-80 rounded-2xl border border-white/[0.06] bg-white/[0.02] backdrop-blur-xl overflow-hidden" data-testid="chat-page">
      <ChatSidebar
        sidebarOpen={sidebarOpen}
        conversations={conversations}
        activeConv={activeConv}
        questionsUsed={questionsUsed}
        questionsLimit={questionsLimit}
        onSetActiveConv={setActiveConv}
        onNewConversation={newConversation}
      />

      {/* Chat Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Chat header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/[0.06]">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setSidebarOpen((prev) => !prev)}
              className="hidden md:flex items-center justify-center w-8 h-8 rounded-lg hover:bg-white/[0.04] text-white/40 hover:text-white/60 transition-colors"
              data-testid="toggle-sidebar"
              aria-label="Afficher ou masquer l’historique" aria-expanded={sidebarOpen}
            >
              <ChevronLeft className={cn('h-4 w-4 transition-transform', !sidebarOpen && 'rotate-180')} />
            </button>
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-[#FFD700]/10 border border-[#FFD700]/20 flex items-center justify-center">
                <Sparkles className="h-4 w-4 text-[#FFD700]" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-white">MIDAS AI</h2>
                <p className="text-xs text-white/60">Assistant pédagogique · disponibilité vérifiée à l’envoi</p>
              </div>
            </div>
          </div>
          <button
            className="flex items-center justify-center w-8 h-8 rounded-lg hover:bg-white/[0.04] text-white/60 hover:text-red-400 transition-colors"
            data-testid="clear-chat-button"
            aria-label="Effacer l’affichage local et commencer une conversation" onClick={newConversation}
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>

        <AIDisclosure
          appName="MIDAS"
          extra="Échanges pédagogiques uniquement. Mémoire personnalisée indisponible ; aucune action financière."
          className="px-4 py-2 text-xs text-white/60 border-b border-white/[0.04] text-center"
        />

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4" data-testid="messages-area" role="log" aria-label="Messages confirmés" aria-live="polite">
          {messages.map((msg, index) => (
            <motion.div
              key={msg.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: index * 0.05 }}
              className={cn(
                'flex gap-3 max-w-3xl',
                msg.role === 'user' ? 'ml-auto flex-row-reverse' : ''
              )}
              data-testid={`message-${msg.id}`}
            >
              <div
                className={cn(
                  'w-8 h-8 rounded-lg flex items-center justify-center shrink-0',
                  msg.role === 'user'
                    ? 'bg-[#FFD700]/10 border border-[#FFD700]/20'
                    : 'bg-white/[0.06] border border-white/[0.08]'
                )}
              >
                {msg.role === 'user' ? (
                  <User className="h-4 w-4 text-[#FFD700]" />
                ) : (
                  <Bot className="h-4 w-4 text-white/60" />
                )}
              </div>
              <div
                className={cn(
                  'rounded-2xl px-4 py-3 text-sm leading-relaxed max-w-[80%]',
                  msg.role === 'user'
                    ? 'bg-[#FFD700]/[0.08] border border-[#FFD700]/10 text-white'
                    : 'bg-white/[0.04] border border-white/[0.06] text-white/80'
                )}
              >
                <div className="whitespace-pre-wrap break-words">{msg.content}</div>
                <p className="text-xs text-white/60 mt-2 text-right">
                  {msg.timestamp}
                </p>
              </div>
            </motion.div>
          ))}

          {loading && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="flex gap-3"
            >
              <div className="w-8 h-8 rounded-lg bg-white/[0.06] border border-white/[0.08] flex items-center justify-center shrink-0">
                <Bot className="h-4 w-4 text-white/60" />
              </div>
              <div className="rounded-2xl bg-white/[0.04] border border-white/[0.06] px-4 py-3">
                <div className="flex items-center gap-1.5">
                  <div className="w-2 h-2 rounded-full bg-[#FFD700]/40 animate-bounce" style={{ animationDelay: '0ms' }} />
                  <div className="w-2 h-2 rounded-full bg-[#FFD700]/40 animate-bounce" style={{ animationDelay: '150ms' }} />
                  <div className="w-2 h-2 rounded-full bg-[#FFD700]/40 animate-bounce" style={{ animationDelay: '300ms' }} />
                </div>
              </div>
            </motion.div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Suggested questions */}
        {messages.length <= 2 && (
          <div className="px-4 pb-2 flex flex-wrap gap-2" data-testid="suggested-questions">
            {SUGGESTED_QUESTIONS.map((q) => (
              <motion.button
                key={q}
                whileTap={{ scale: 0.97 }}
                whileHover={{ scale: 1.02 }}
                onClick={() => handleSuggestedQuestion(q)}
                className="px-3 py-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] text-xs text-white/50 hover:text-white/70 hover:border-[#FFD700]/20 transition-all"
              >
                <Zap className="h-3 w-3 inline mr-1 text-[#FFD700]/40" />
                {q}
              </motion.button>
            ))}
          </div>
        )}

        {sendError && <p role="alert" className="mx-4 p-3 border border-amber-500/30 rounded-xl text-sm text-amber-100">{sendError}</p>}
        <ChatInput
          input={input}
          loading={loading}
          onInputChange={setInput}
          onSend={handleSend}
          onKeyDown={handleKeyDown}
        />
      </div>
    </div>
  );
}
