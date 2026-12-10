import '../components/openuiDevtoolsGuard';
import { createLibrary, defineComponent } from '@openuidev/react-lang';
import { z } from 'zod/v4';
import { AnswerContent, Equation, Prose } from '../components/AiMessageOpenUIContent';
import CodeCanvas from '../components/CodeCanvas';

const ProseComponent = defineComponent({
  name: 'Prose',
  description: 'Safe Markdown text.',
  props: z.object({ value: z.string() }),
  component: ({ props }) => <Prose value={props.value} />,
});

const EquationComponent = defineComponent({
  name: 'Equation',
  description: 'A display equation.',
  props: z.object({ value: z.string() }),
  component: ({ props }) => <Equation value={props.value} />,
});

const CodeComponent = defineComponent({
  name: 'Code',
  description: 'A code canvas.',
  props: z.object({ value: z.string(), language: z.string(), filename: z.string().optional() }),
  component: ({ props }) => <CodeCanvas code={props.value} language={props.language} filename={props.filename} />,
});

const Answer = defineComponent({
  name: 'Answer',
  description: 'An ordered answer containing prose, equations, and code.',
  props: z.object({ children: z.array(z.union([ProseComponent.ref, EquationComponent.ref, CodeComponent.ref])) }),
  component: AnswerContent,
});

export const answerLibrary = createLibrary({
  root: 'Answer',
  components: [Answer, ProseComponent, EquationComponent, CodeComponent],
});
