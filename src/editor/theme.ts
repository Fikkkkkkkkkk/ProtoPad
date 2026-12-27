import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { tags } from '@lezer/highlight';

const view = EditorView.theme(
  {
    '&': { color: 'var(--text)', backgroundColor: 'var(--surface)' },
    '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.55' },
    '.cm-content': { caretColor: 'var(--text)' },
    '.cm-cursor': { borderLeftColor: 'var(--text)' },
    '&.cm-focused': { outline: 'none' },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground':
      { backgroundColor: '#2b4a78' },
    '.cm-gutters': {
      color: 'var(--faint)',
      backgroundColor: 'var(--surface)',
      borderRight: '1px solid var(--border)',
    },
    '.cm-activeLine': { backgroundColor: '#ffffff08' },
    '.cm-activeLineGutter': { color: 'var(--text)', backgroundColor: '#ffffff08' },
    '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': { backgroundColor: '#3b4658' },
    '.cm-tooltip, .cm-panels': {
      color: 'var(--text)',
      backgroundColor: 'var(--raised)',
      border: '1px solid var(--border)',
    },
    '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: '#2b4a78' },
  },
  { dark: true },
);

const colors = HighlightStyle.define([
  { tag: [tags.keyword, tags.modifier, tags.controlKeyword], color: '#c792ea' },
  { tag: [tags.typeName, tags.className, tags.standard(tags.name)], color: '#6cc7c1' },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: '#7fb0f5' },
  { tag: [tags.string, tags.special(tags.string)], color: '#a5c882' },
  { tag: [tags.number, tags.bool, tags.null], color: '#e0a370' },
  { tag: [tags.comment], color: '#75808f', fontStyle: 'italic' },
  { tag: [tags.processingInstruction, tags.meta], color: '#d3869b' },
]);

export const theme = [view, syntaxHighlighting(colors)];
