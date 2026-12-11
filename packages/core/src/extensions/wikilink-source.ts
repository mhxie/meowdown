import { definePlugin, Priority, withPriority, type PlainExtension } from '@prosekit/core'
import { Plugin, PluginKey, TextSelection, type EditorState } from '@prosekit/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@prosekit/pm/view'

import type { MdWikilinkAttrs } from './inline-marks.ts'
import { getMarkRangeAt } from './mark-range.ts'
import { findWikilinkForElement } from './wikilink-click.ts'

interface SourceRange {
  from: number
  to: number
}

const sourceKey = new PluginKey<SourceRange | null>('meowdown-wikilink-source')

/**
 * Whether the character at `pos` is in a revealed wikilink's source.
 */
export function isEditingWikilinkSource(state: EditorState, pos: number): boolean {
  const range = sourceKey.getState(state)
  return range != null && pos >= range.from && pos < range.to
}

function revealSource(view: EditorView, event: MouseEvent | KeyboardEvent): boolean {
  if (!view.editable || !(event.target instanceof HTMLElement)) return false
  const element = event.target.closest<HTMLElement>('.md-wikilink-view-preview.meowdown-reference')
  if (element) return revealRange(view, event, findWikilinkForElement(view, element))
  // A click reveals only the reference it hits; the selected reference is a
  // keyboard target, so Alt-clicking elsewhere keeps its default behavior.
  if (event instanceof MouseEvent) return false
  const selected = getMarkRangeAt(view.state, view.state.selection.from, 'mdWikilink')
  const selectedReference =
    selected &&
    (selected.mark.attrs as MdWikilinkAttrs).appearance === 'reference' &&
    selected.from === view.state.selection.from &&
    selected.to === view.state.selection.to
      ? selected
      : undefined
  return revealRange(view, event, selectedReference)
}

function revealRange(
  view: EditorView,
  event: Event,
  range: SourceRange | null | undefined,
): boolean {
  if (!range) return false
  event.preventDefault()
  view.dispatch(
    view.state.tr
      .setMeta(sourceKey, { from: range.from, to: range.to })
      .setMeta('addToHistory', false)
      .setSelection(TextSelection.create(view.state.doc, range.from + 2))
      .scrollIntoView(),
  )
  view.focus()
  return true
}

/**
 * Reveal a numbered wikilink's source with Alt-click or Alt-Enter. Source edits
 * remain ordinary document transactions; Escape or leaving the range folds it.
 */
export function defineWikilinkSourceEditing(): PlainExtension {
  return withPriority(
    definePlugin(
      new Plugin<SourceRange | null>({
        key: sourceKey,
        state: {
          init: () => null,
          apply: (transaction, previous) => {
            const requested = transaction.getMeta(sourceKey) as SourceRange | null | undefined
            if (requested !== undefined) return requested
            if (!previous) return null
            const range = {
              from: transaction.mapping.map(previous.from, -1),
              to: transaction.mapping.map(previous.to, 1),
            }
            const { from, to } = transaction.selection
            return range.from < range.to && from >= range.from && to <= range.to ? range : null
          },
        },
        props: {
          decorations: (state) => {
            const range = sourceKey.getState(state)
            if (!range) return null
            return DecorationSet.create(state.doc, [
              Decoration.inline(range.from, range.to, { class: 'md-wikilink-source-editing' }),
            ])
          },
          handleDOMEvents: {
            mousedown: (view, event) => event.altKey && revealSource(view, event),
            keydown: (view, event) => {
              if (event.altKey && event.key === 'Enter') return revealSource(view, event)
              if (event.key !== 'Escape') return false
              const range = sourceKey.getState(view.state)
              if (!range) return false
              event.preventDefault()
              const mark = getMarkRangeAt(view.state, range.from, 'mdWikilink')
              view.dispatch(
                view.state.tr
                  .setMeta(sourceKey, null)
                  .setMeta('addToHistory', false)
                  .setSelection(TextSelection.create(view.state.doc, mark?.to ?? range.to)),
              )
              return true
            },
          },
        },
      }),
    ),
    Priority.high,
  )
}
