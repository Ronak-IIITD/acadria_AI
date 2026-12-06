import { useState, useRef, useEffect, useLayoutEffect, useCallback, useContext, lazy, Suspense, FC } from 'react';
import { useAuth } from '@clerk/react';
import type { ChatMessage, SourceReference, StudyFile } from '../types';
import { AiModel, isOpenRouterModel } from '../types';
import SendIcon from './icons/SendIcon';
import SparklesIcon from './icons/SparklesIcon';
import { getAiResponse, getAiSummary } from '../services/geminiService';
import AIAvatarIcon from './icons/AIAvatarIcon';
import SearchIcon from './icons/SearchIcon';
import CloseIcon from './icons/CloseIcon';
import SummarizeIcon from './icons/SummarizeIcon';
import DocumentIcon from './icons/DocumentIcon';
import FileIcon from './FileIcon';
import MicrophoneIcon from './icons/MicrophoneIcon';
import StopCircleIcon from './icons/StopCircleIcon';
import ToggleSwitch from './ToggleSwitch';
import { ThemeContext } from '../contexts/ThemeContext';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { vscDarkPlus, oneLight } from 'react-syntax-highlighter/dist/esm/styles/prism';
import CodeCanvas from './CodeCanvas';
import StudyToolsBar from './StudyToolsBar';
import ChatInputArea from './ChatInputArea';
import SpotlightCard from './SpotlightCard';
import { ArrowUpRight, BookOpen, Network, MessageCircleQuestion } from 'lucide-react';

const AiMessageRenderer = lazy(() => import('./AiMessageRenderer'));

interface ChatWindowProps {
  files: StudyFile[];
  model: AiModel;
  onModelChange: (model: AiModel) => void;
  levelUpEnabled: boolean;
  onToggleLevelUp: (enabled: boolean) => void;
  pendingQuestion?: string;
  onQuestionSent?: () => void;
  onQuizClick?: () => void;
  onFlashcardsClick?: () => void;
  onOpenSources?: () => void;
  onSourceClick?: (source: SourceReference) => void;
}

// Type definitions for the Web Speech API
interface SpeechRecognition extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onend: () => void;
  onerror: (event: any) => void;
  onresult: (event: any) => void;
  start: () => void;
  stop: () => void;
}

declare global {
  interface Window {
    SpeechRecognition: { new(): SpeechRecognition };
    webkitSpeechRecognition: { new(): SpeechRecognition };
  }
}

const MAX_INPUT_LENGTH = 2000;

const starters = [
  { title: 'See the big picture', detail: 'Start with the essentials', icon: BookOpen, question: 'Give me an overview of the most important ideas in my selected sources.' },
  { title: 'Connect the ideas', detail: 'Find what fits together', icon: Network, question: 'How do the main ideas in my selected sources connect? Explain with an example.' },
  { title: 'Go a little deeper', detail: 'Make the difficult parts click', icon: MessageCircleQuestion, question: 'Explain the most challenging concept in my selected sources, step by step.' },
];

const WelcomeState: FC<{ hasSources?: boolean; onStart: (question: string) => void; onOpenSources?: () => void }> = ({ hasSources = false, onStart, onOpenSources }) => (
  <div className="workspace-welcome">
    <div className="workspace-welcome-mark" aria-hidden="true"><AIAvatarIcon className="h-7 w-7" /></div>
    <h2>What would you like to learn?</h2>
    <p>{hasSources
      ? 'A fresh perspective on your material. Find the big picture, untangle a concept, or follow your curiosity.'
      : 'Add your notes and readings, or select the sources you want to explore. Your next question starts here.'}</p>
    {hasSources ? (
      <div className="workspace-starters">
        {starters.map(({ title, detail, icon: Icon, question }) => (
          <SpotlightCard key={title}>
            <button onClick={() => onStart(question)} className="workspace-starter">
              <Icon size={20} aria-hidden="true" />
              <span><strong>{title}</strong><span>{detail}</span></span>
              <ArrowUpRight size={16} aria-hidden="true" />
            </button>
          </SpotlightCard>
        ))}
      </div>
    ) : (
      <button className="workspace-add-sources" onClick={onOpenSources}><BookOpen size={18} aria-hidden="true" /> Choose your sources <ArrowUpRight size={16} aria-hidden="true" /></button>
    )}
  </div>
);

const CalmChatWindow: FC<ChatWindowProps> = ({ 
  files, 
  model,
  onModelChange,
  levelUpEnabled,
  onToggleLevelUp,
  pendingQuestion, 
  onQuestionSent,
  onQuizClick,
  onFlashcardsClick,
  onOpenSources,
  onSourceClick
}) => {
  const { theme } = useContext(ThemeContext);
  const { isLoaded, isSignedIn, userId } = useAuth();
  const selectedDocumentIds = [...new Set(files.map(file => file.id).filter(id => id.trim() !== ''))].sort();
  const contextKey = import.meta.env.VITE_RAG_V2_PLANNING_ENABLED === 'true' &&
    isLoaded && isSignedIn && userId?.trim() && selectedDocumentIds.length
    ? JSON.stringify([userId, selectedDocumentIds])
    : null;
  const recentQuestionsRef = useRef<{ key: string | null; questions: string[] }>({ key: null, questions: [] });
  useLayoutEffect(() => {
    const context = { key: contextKey, questions: [] as string[] };
    recentQuestionsRef.current = context;
    return () => {
      if (recentQuestionsRef.current === context) {
        recentQuestionsRef.current = { key: null, questions: [] };
      }
    };
  }, [contextKey]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSummaryModalOpen, setIsSummaryModalOpen] = useState(false);
  const [summaryView, setSummaryView] = useState<'options' | 'selectFile'>('options');
  const [isListening, setIsListening] = useState(false);
  const [isSpeechSupported, setIsSpeechSupported] = useState(false);
  const [useWebSearch, setUseWebSearch] = useState(false);
  const webSearchEnabled = useWebSearch && !isOpenRouterModel(model);
  
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const recognitionRef = useRef<SpeechRecognition | null>(null);
  const textPrefixRef = useRef('');

  // Scroll to bottom
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  // Load messages from localStorage
  useEffect(() => {
    try {
      const savedMessages = localStorage.getItem('chatHistory');
      if (savedMessages) {
        const parsedMessages: any[] = JSON.parse(savedMessages);
        const migratedMessages: ChatMessage[] = parsedMessages.map(msg => {
          let newMsg = { ...msg };
          // @ts-ignore
          if (newMsg.followUpSuggestion) {
            // @ts-ignore
            const suggestion = newMsg.followUpSuggestion;
            if (typeof suggestion === 'string') {
              newMsg.followUpSuggestions = [{ displayText: suggestion, query: suggestion }];
            } else if (typeof suggestion === 'object' && suggestion.displayText) {
              newMsg.followUpSuggestions = [suggestion];
            }
            // @ts-ignore
            delete newMsg.followUpSuggestion;
          }
          return newMsg;
        });
        setMessages(migratedMessages);
      }
    } catch {
      console.error("Failed to load chat history");
      localStorage.removeItem('chatHistory');
    }
  }, []);

  // Initialize Speech Recognition
  useEffect(() => {
    const SpeechRecognitionAPI = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SpeechRecognitionAPI) {
      setIsSpeechSupported(true);
      const recognitionInstance = new SpeechRecognitionAPI();
      recognitionInstance.continuous = true;
      recognitionInstance.interimResults = true;
      recognitionInstance.lang = 'en-US';

      recognitionInstance.onresult = (event) => {
        const transcript = Array.from(event.results)
          .map((result: any) => result[0])
          .map((result: any) => result.transcript)
          .join('');
        
        const prefix = textPrefixRef.current;
        const separator = prefix.length > 0 && !/\s$/.test(prefix) ? ' ' : '';
        setInput(prefix + separator + transcript);
      };
      
      recognitionInstance.onend = () => {
        setIsListening(false);
        if (textareaRef.current) {
          textareaRef.current.focus();
        }
      };

      recognitionInstance.onerror = (event) => {
        console.error('Speech recognition error', event.error);
        setIsListening(false);
      };
      
      recognitionRef.current = recognitionInstance;
    }
  }, []);

  // Save messages
  useEffect(() => {
    if (messages.length > 0) {
      localStorage.setItem('chatHistory', JSON.stringify(messages));
    }
  }, [messages]);

  // Auto-scroll
  useLayoutEffect(() => {
    if (!searchQuery) {
      scrollToBottom();
    }
  }, [messages, searchQuery]);

  // Clear chat if no files
  useEffect(() => {
    if (files.length === 0) {
      setMessages([]);
      localStorage.removeItem('chatHistory');
    }
  }, [files]);

  // Handle pending question
  useEffect(() => {
    if (pendingQuestion && pendingQuestion.trim() !== '') {
      setInput(pendingQuestion);
      if (textareaRef.current) {
        textareaRef.current.focus();
      }
      setTimeout(() => {
        handleSend(pendingQuestion);
        onQuestionSent?.();
      }, 100);
    }
  }, [pendingQuestion]);
  
  const handleSend = useCallback(async (messageToSend?: string) => {
    if (model === AiModel.PPLX_DECIDER_V1_3) return;
    const textToSend = messageToSend || input;
    if (textToSend.trim() === '' || isLoading || textToSend.length > MAX_INPUT_LENGTH) return;
    const context = recentQuestionsRef.current;
    const recentQuestions = context.key && context.key === contextKey
      ? context.questions.filter(question => question !== textToSend)
      : [];

    const userMessage: ChatMessage = {
      id: `user-${Date.now()}`,
      text: textToSend,
      sender: 'user',
      timestamp: Date.now(),
    };
    
    setMessages(prev => [...prev, userMessage]);
    
    if (!messageToSend) {
      setInput('');
    }
    
    setIsLoading(true);

    const typingIndicator: ChatMessage = {
      id: `ai-typing-${Date.now()}`,
      text: '',
      sender: 'ai',
      isTyping: true,
      timestamp: Date.now(),
    };
    setMessages(prev => [...prev, typingIndicator]);

    try {
      console.log('📤 [CalmChat] Sending question to AI');
      console.log('🤖 [CalmChat] Using model:', model);
      console.log('🚀 [CalmChat] Level Up+ mode:', levelUpEnabled ? 'ENABLED' : 'disabled');
      const performWebSearch = webSearchEnabled;
      const { blocks, suggestions: followUpSuggestions, sources, metadata } = await getAiResponse(
        textToSend, 
        files, 
        performWebSearch,
        model,  // ← Pass selected model to API
        levelUpEnabled,  // ← NEW: Pass Level Up+ mode to API
        userId && recentQuestions.length ? { userId, questions: recentQuestions } : undefined
      );
      if (context.key && context.key === contextKey && recentQuestionsRef.current === context) {
        context.questions = [...context.questions, textToSend].slice(-3);
      }
      
      console.log('📥 [CalmChat] Received response');
      
      // Log context quality information
      if (metadata?.context_quality !== undefined) {
        const quality = metadata.context_quality;
        if (quality >= 0.7) {
          console.log('✅ High quality context retrieved:', quality.toFixed(2));
        } else if (quality >= 0.3) {
          console.log('⚠️ Medium quality context retrieved:', quality.toFixed(2));
        } else {
          console.warn('❌ Low quality context:', quality.toFixed(2));
        }
      }
      
      if (!blocks || blocks.length === 0) {
        console.warn('⚠️ [CalmChat] Received empty blocks array!');
      }
      
      const aiMessage: ChatMessage = {
        id: `ai-${Date.now()}`,
        text: '', // Legacy field, kept for compatibility
        blocks: blocks,
        sender: 'ai',
        timestamp: Date.now(),
        followUpSuggestions,
        sources,
        metadata, // Include metadata for potential UI display
      };

      setMessages(prev => prev.filter(m => !m.isTyping).concat(aiMessage));
    } catch (error) {
      console.error("Failed to get AI response");
      let message = "I'm having trouble connecting right now. Please try again in a moment.";
      if (isOpenRouterModel(model) && error instanceof Error &&
          'errorType' in error && typeof error.errorType === 'string' &&
          ['provider_configuration', 'provider_timeout', 'provider_error', 'model_unavailable', 'model_overload'].includes(error.errorType)) {
        const originalMessage = 'originalMessage' in error ? error.originalMessage : undefined;
        message = typeof originalMessage === 'string' && originalMessage.trim()
          ? originalMessage
          : error.message.trim() || message;
      }
      const errorMessage: ChatMessage = {
        id: `ai-error-${Date.now()}`,
        text: message,
        blocks: [{ type: 'text', value: message }],
        sender: 'ai',
        timestamp: Date.now(),
      };
      setMessages(prev => prev.filter(m => !m.isTyping).concat(errorMessage));
    } finally {
      setIsLoading(false);
    }
  }, [input, isLoading, files, webSearchEnabled, model, levelUpEnabled, contextKey, userId]);

  const handleRequestSummary = useCallback(async (type: 'chat' | 'document', file?: StudyFile) => {
    setIsSummaryModalOpen(false);
    
    let userMessageText = '';
    let contentToSummarize: ChatMessage[] | StudyFile;

    if (type === 'chat') {
      userMessageText = "Please summarize our conversation.";
      contentToSummarize = messages;
    } else if (file) {
      userMessageText = `Please summarize the document: "${file.name}"`;
      contentToSummarize = file;
    } else {
      return;
    }

    const userMessage: ChatMessage = {
      id: `user-${Date.now()}`,
      text: userMessageText,
      sender: 'user',
      timestamp: Date.now(),
    };
    
    setMessages(prev => [...prev, userMessage]);
    setIsLoading(true);

    const typingIndicator: ChatMessage = {
      id: `ai-typing-${Date.now()}`,
      text: '',
      sender: 'ai',
      isTyping: true,
      timestamp: Date.now(),
    };
    setMessages(prev => [...prev, typingIndicator]);

    try {
      const { blocks } = await getAiSummary(type, contentToSummarize);
      
      const aiMessage: ChatMessage = {
        id: `ai-summary-${Date.now()}`,
        text: '', // Legacy field
        blocks: blocks,
        sender: 'ai',
        timestamp: Date.now(),
      };

      setMessages(prev => prev.filter(m => !m.isTyping).concat(aiMessage));
    } catch {
      console.error("Failed to get AI summary");
      const errorMessage: ChatMessage = {
        id: `ai-error-${Date.now()}`,
        text: "Sorry, I couldn't generate the summary. Please try again.",
        blocks: [{ type: 'text', value: "Sorry, I couldn't generate the summary. Please try again." }],
        sender: 'ai',
        timestamp: Date.now(),
      };
      setMessages(prev => prev.filter(m => !m.isTyping).concat(errorMessage));
    } finally {
      setIsLoading(false);
      setSummaryView('options');
    }
  }, [messages]);

  const handleToggleListening = useCallback(() => {
    const recognition = recognitionRef.current;
    if (!recognition) return;

    if (isListening) {
      recognition.stop();
    } else {
      textPrefixRef.current = input;
      recognition.start();
      setIsListening(true);
    }
  }, [isListening, input]);
  
  const isOverLimit = input.length > MAX_INPUT_LENGTH;
  const isApproachingLimit = !isOverLimit && input.length >= MAX_INPUT_LENGTH * 0.9;

  const markdownComponents = {
    code({ node, inline, className, children, ...props }: any) {
      const match = /language-(\w+)/.exec(className || '');
      const code = String(children).replace(/\n$/, '');
      
      // Use CodeCanvas for block code
      if (!inline && match) {
        return (
          <CodeCanvas 
            code={code}
            language={match[1]}
          />
        );
      }
      
      // Use inline code for inline snippets
      return (
        <code className={className} {...props}>
          {children}
        </code>
      );
    },
    li({ node, children, ...props }: any) {
      // Add better spacing for list items containing math
      return (
        <li className="my-2 leading-relaxed" {...props}>
          {children}
        </li>
      );
    },
    ul({ node, children, ...props }: any) {
      // Add spacing around unordered lists
      return (
        <ul className="space-y-1 my-3" {...props}>
          {children}
        </ul>
      );
    },
    ol({ node, children, ...props }: any) {
      // Add spacing around ordered lists
      return (
        <ol className="space-y-1 my-3" {...props}>
          {children}
        </ol>
      );
    },
  };

  const placeholderText = files.length > 0
    ? webSearchEnabled
      ? "Ask anything (web search enabled)..."
      : "Ask about your sources"
    : "Choose a source to start chatting";

  const filteredMessages = searchQuery.trim() 
    ? messages.filter(m => m.text.toLowerCase().includes(searchQuery.toLowerCase()))
    : messages;

  return (
    <div className="chat-container">
      {/* Study Tools Bar */}
      <StudyToolsBar
        onQuizClick={() => onQuizClick?.()}
        onFlashcardsClick={() => onFlashcardsClick?.()}
        disabled={files.length === 0}
      />
      
      {/* Search Bar */}
      {messages.length > 0 && (
        <div className="workspace-search relative px-6">
          <div className="absolute inset-y-0 left-10 flex items-center pointer-events-none">
            <SearchIcon className="h-4 w-4 text-gray-400 dark:text-gray-500" />
          </div>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search conversation..."
            className="w-full chat-input py-3 pl-11 pr-12 text-sm"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute inset-y-0 right-10 flex items-center button-icon"
              aria-label="Clear search"
            >
              <CloseIcon className="h-4 w-4" />
            </button>
          )}
        </div>
      )}

      {/* Messages Area */}
      <div 
        ref={scrollContainerRef} 
        className="workspace-messages flex-grow min-h-0 overflow-y-auto space-y-6"
      >
        {filteredMessages.length === 0 && files.length === 0 ? (
          <WelcomeState onStart={setInput} onOpenSources={onOpenSources} />
        ) : filteredMessages.length === 0 && searchQuery ? (
          <div className="flex items-center justify-center h-full">
            <p className="text-center text-sm text-gray-500 dark:text-gray-400">
              No messages found for "<strong>{searchQuery}</strong>"
            </p>
          </div>
        ) : filteredMessages.length === 0 ? (
          <WelcomeState hasSources onStart={question => {
            setInput(question);
            textareaRef.current?.focus();
          }} />
        ) : (
          filteredMessages.map((msg) => (
            <div 
              key={msg.id}
              className={`chat-message ${msg.sender === 'user' ? 'chat-message-user' : ''}`}
              style={{ animationDelay: '0ms' }}
            >
              {msg.sender === 'ai' && (
                <div className="chat-avatar">
                  <AIAvatarIcon className="h-5 w-5" />
                </div>
              )}
              <div className={`flex flex-col gap-3 ${msg.sender === 'ai' ? 'flex-1 min-w-0' : ''}`}>
                <div className={`chat-bubble ${msg.sender === 'user' ? 'chat-bubble-user' : 'chat-bubble-ai'}`}>
                  {msg.isTyping ? (
                    <div role="status" aria-label="Writing an answer" className="flex items-center space-x-2 py-1">
                      <span className="h-2 w-2 rounded-full bg-gray-400 dark:bg-gray-500 animate-typing-bounce"></span>
                      <span className="h-2 w-2 rounded-full bg-gray-400 dark:bg-gray-500 animate-typing-bounce [animation-delay:0.2s]"></span>
                      <span className="h-2 w-2 rounded-full bg-gray-400 dark:bg-gray-500 animate-typing-bounce [animation-delay:0.4s]"></span>
                    </div>
                  ) : msg.sender === 'ai' ? (
                    <div className="markdown-content">
                      {msg.blocks && msg.blocks.length > 0 ? (
                        <Suspense fallback={<p role="status">Formatting answer…</p>}>
                          <AiMessageRenderer blocks={msg.blocks} />
                        </Suspense>
                      ) : (
                        <p className="text-gray-500 dark:text-gray-400">No response generated</p>
                      )}
                    </div>
                  ) : (
                    <p className="whitespace-pre-wrap">{msg.text}</p>
                  )}
                </div>
                
                {!msg.isTyping && msg.timestamp && (
                  <p className={`text-xs text-gray-400 dark:text-gray-500 ${msg.sender === 'user' ? 'text-right pr-2' : 'px-2'}`}>
                    {new Date(msg.timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                  </p>
                )}

                {msg.sender === 'ai' && msg.sources && msg.sources.length > 0 && !isLoading && (
                  <div className="px-2">
                    <p className="text-xs font-medium text-gray-500 dark:text-gray-400 mb-2">Sources:</p>
                    <div className="flex flex-wrap gap-2">
                      {[...new Map(msg.sources.map(source => [sourceBadgeKey(source), source])).entries()].map(([key, source]) => {
                        const sourceTitle = typeof source === 'string' ? source : source.title;
                        const sourcePage = typeof source === 'string' ? undefined : source.page;
                        const documentId = typeof source === 'string' ? undefined : source.document_id;
                        const sourceFile = files.find(f => documentId ? f.id === documentId : f.name === sourceTitle);
                        const displayText = sourcePage ? `${sourceTitle} (p. ${sourcePage})` : sourceTitle;
                        return (
                          <button
                            type="button"
                            key={key}
                            onClick={() => typeof source !== 'string' && onSourceClick?.(source)}
                            disabled={!documentId || !onSourceClick}
                            className="flex items-center px-3 py-1.5 text-xs font-medium rounded-full bg-white/60 dark:bg-gray-800/40 border border-gray-200/60 dark:border-gray-700/40 shadow-sm disabled:cursor-default enabled:hover:border-amber-400/70 enabled:hover:text-amber-700 dark:enabled:hover:text-amber-300"
                            title={displayText}
                            aria-label={documentId && onSourceClick ? `${displayText} — open citation` : undefined}
                          >
                            {sourceFile && <FileIcon type={sourceFile.type} className="h-3.5 w-3.5 mr-1.5" />}
                            <span className="truncate">{displayText}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {msg.sender === 'ai' && msg.followUpSuggestions && msg.followUpSuggestions.length > 0 && !isLoading && (
                  <div className="flex flex-wrap gap-2 px-2">
                    {msg.followUpSuggestions.map((suggestion, i) => (
                      <button
                        key={i}
                        onClick={() => handleSend(suggestion.query)}
                        className="button-ghost text-xs"
                      >
                        {suggestion.displayText}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Input Area */}
      <ChatInputArea
        input={input}
        onInputChange={setInput}
        onSend={() => handleSend()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            handleSend();
          }
        }}
        isLoading={isLoading}
        disabled={files.length === 0 || isOverLimit}
        placeholder={placeholderText}
        selectedModel={model}
        onModelChange={onModelChange}
        levelUpEnabled={levelUpEnabled}
        onToggleLevelUp={onToggleLevelUp}
        selectedFiles={files}
        useWebSearch={webSearchEnabled}
        onToggleWebSearch={setUseWebSearch}
        textareaRef={textareaRef}
      />

      {/* Summary Modal */}
      {isSummaryModalOpen && (
        <div
          className="fixed inset-0 bg-black/20 dark:bg-black/40 backdrop-blur-xl flex items-center justify-center z-[100] animate-fade-in"
          onClick={() => {
            setIsSummaryModalOpen(false);
            setSummaryView('options');
          }}
          aria-modal="true"
          role="dialog"
        >
          <div
            className="relative glass-card max-w-md w-full mx-4 p-8 animate-fade-in-up"
            onClick={e => e.stopPropagation()}
          >
            <button 
              onClick={() => {
                setIsSummaryModalOpen(false);
                setSummaryView('options');
              }}
              className="absolute top-5 right-5 button-icon"
              aria-label="Close summary options"
            >
              <CloseIcon className="h-5 w-5" />
            </button>
            
            {summaryView === 'options' && (
              <div>
                <h3 className="text-xl font-semibold text-gray-800 dark:text-gray-100 mb-3" style={{ letterSpacing: '-0.01em' }}>
                  Generate Summary
                </h3>
                <p className="text-sm text-gray-500 dark:text-gray-400 mb-6 leading-relaxed">
                  What would you like to summarize?
                </p>
                <div className="space-y-3">
                  <button
                    onClick={() => handleRequestSummary('chat')}
                    disabled={messages.filter(m => !m.isTyping).length === 0}
                    className="w-full text-left flex items-center p-5 rounded-2xl transition-all hover:bg-white/90 dark:hover:bg-gray-800/60 disabled:opacity-40 disabled:cursor-not-allowed border border-gray-200/50 dark:border-gray-700/30 bg-white/70 dark:bg-gray-800/40"
                  >
                    <div className="p-3 rounded-xl mr-4 bg-purple-100/60 dark:bg-purple-900/20">
                      <SummarizeIcon className="h-5 w-5 text-purple-600 dark:text-purple-400" />
                    </div>
                    <div>
                      <p className="font-medium text-gray-800 dark:text-gray-100 mb-0.5">Chat History</p>
                      <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">Summarize the current conversation</p>
                    </div>
                  </button>
                  <button
                    onClick={() => setSummaryView('selectFile')}
                    disabled={files.length === 0}
                    className="w-full text-left flex items-center p-5 rounded-2xl transition-all hover:bg-white/90 dark:hover:bg-gray-800/60 disabled:opacity-40 disabled:cursor-not-allowed border border-gray-200/50 dark:border-gray-700/30 bg-white/70 dark:bg-gray-800/40"
                  >
                    <div className="p-3 rounded-xl mr-4 bg-blue-100/60 dark:bg-blue-900/20">
                      <DocumentIcon className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                    </div>
                    <div>
                      <p className="font-medium text-gray-800 dark:text-gray-100 mb-0.5">A Document</p>
                      <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">Select one of your uploaded files</p>
                    </div>
                  </button>
                </div>
              </div>
            )}

            {summaryView === 'selectFile' && (
              <div>
                <button 
                  onClick={() => setSummaryView('options')} 
                  className="button-ghost text-sm mb-5"
                >
                  ← Back to options
                </button>
                <h3 className="text-xl font-semibold text-gray-800 dark:text-gray-100 mb-5" style={{ letterSpacing: '-0.01em' }}>
                  Select a Document
                </h3>
                <div className="max-h-64 overflow-y-auto space-y-2">
                  {files.map(file => (
                    <button
                      key={file.id}
                      onClick={() => handleRequestSummary('document', file)}
                      className="w-full text-left flex items-center p-4 rounded-xl transition-all hover:bg-white/90 dark:hover:bg-gray-800/60 border border-gray-200/50 dark:border-gray-700/30 bg-white/70 dark:bg-gray-800/40"
                    >
                      <FileIcon type={file.type} className="h-5 w-5 mr-3 flex-shrink-0" />
                      <span className="font-medium text-sm text-gray-700 dark:text-gray-200 truncate">{file.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

function sourceBadgeKey(source: string | SourceReference): string {
  if (typeof source === 'string') return JSON.stringify(['title', source, null]);
  return JSON.stringify([
    source.document_id ? 'id' : 'title', source.document_id || source.title, source.page ?? null,
  ]);
}

export default CalmChatWindow;
