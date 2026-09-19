<template>
  <div class="milkdown-editor" @click.capture="onEditorClick">
    <Milkdown />
  </div>
</template>

<script setup lang="ts">
import { Crepe } from '@milkdown/crepe'
import { Milkdown, useEditor } from '@milkdown/vue'
import { $prose } from '@milkdown/kit/utils'
import { Plugin, PluginKey } from '@milkdown/kit/prose/state'
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view'
import { onBeforeUnmount } from 'vue'
import { getAllImages } from '../utils/storage'
import { normalizeGitHubAlertMarkers } from '../utils/milkdown'
import { getGitHubAlertType } from '../utils/github-alerts'
import '@milkdown/crepe/theme/common/style.css'
import '@milkdown/crepe/theme/frame.css'

const props = defineProps<{ modelValue: string; onGalleryRequest?: () => void }>()
const emit = defineEmits<{
  'update:modelValue': [value: string]
  'editor-ready': [editor: Crepe]
}>()
const objectUrls = new Map<string, string>()

const githubAlertPlugin = $prose(() => new Plugin({
  key: new PluginKey('GITHUB_MARKDOWN_ALERTS'),
  props: {
    decorations: (state) => {
      const decorations: Decoration[] = []
      state.doc.descendants((node, pos) => {
        if (node.type.name !== 'blockquote') return
        const marker = (node.firstChild?.textContent ?? '').match(/^\\?\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/i)?.[0] ?? ''
        const type = getGitHubAlertType(marker)
        if (!type) return
        decorations.push(Decoration.node(pos, pos + node.nodeSize, {
          class: `markdown-alert markdown-alert-${type}`,
        }))
        decorations.push(Decoration.inline(pos + 2, pos + 2 + marker.length, {
          class: 'markdown-alert-marker',
        }))
      })
      return DecorationSet.create(state.doc, decorations)
    },
  },
}))

const pageBreakPlugin = $prose(() => new Plugin({
  key: new PluginKey('PAGE_BREAK_DECORATION'),
  props: {
    decorations: (state) => {
      const decorations: Decoration[] = []
      state.doc.descendants((node, pos) => {
        if (!node.isText) return
        const text = node.text || ''
        // Look for the page break HTML pattern
        const pageBreakRegex = /<div\s+style="page-break-(?:after|before):\s*always;?">\s*<\/div>/gi
        let match
        while ((match = pageBreakRegex.exec(text)) !== null) {
          const from = pos + match.index
          const to = from + match[0].length
          decorations.push(Decoration.inline(from, to, {
            class: 'page-break-marker',
            nodeName: 'span',
          }))
        }
      })
      return DecorationSet.create(state.doc, decorations)
    },
    handleKeyDown(view, event) {
      if (event.key !== 'Backspace' && event.key !== 'Delete') return false

      const { state } = view
      const { from, to } = state.selection

      // Only handle when cursor is collapsed (no selection)
      if (from !== to) return false

      const pageBreakRegex = /<div\s+style="page-break-(?:after|before):\s*always;?">\s*<\/div>/g

      // For Backspace: check if cursor is right after a page break
      if (event.key === 'Backspace' && from > 0) {
        let foundPageBreak = false
        let deleteFrom = 0
        let deleteTo = 0

        state.doc.descendants((node, pos) => {
          if (foundPageBreak || !node.isText) return
          const text = node.text || ''
          const nodeEnd = pos + text.length

          // Check if cursor is within or right after this text node
          if (from > pos && from <= nodeEnd) {
            const offsetInNode = from - pos
            const textBefore = text.slice(0, offsetInNode)

            // Find all page break matches
            const matches = Array.from(textBefore.matchAll(pageBreakRegex))
            if (matches.length > 0) {
              const lastMatch = matches[matches.length - 1]
              const matchEnd = lastMatch.index! + lastMatch[0].length

              // If cursor is right after the page break
              if (matchEnd === offsetInNode) {
                deleteFrom = pos + lastMatch.index!
                deleteTo = pos + matchEnd
                foundPageBreak = true
              }
            }
          }
        })

        if (foundPageBreak) {
          const tr = state.tr.delete(deleteFrom, deleteTo)
          view.dispatch(tr)
          return true
        }
      }

      // For Delete: check if cursor is right before a page break
      if (event.key === 'Delete') {
        let foundPageBreak = false
        let deleteFrom = 0
        let deleteTo = 0

        state.doc.descendants((node, pos) => {
          if (foundPageBreak || !node.isText) return
          const text = node.text || ''
          const nodeEnd = pos + text.length

          // Check if cursor is within this text node
          if (from >= pos && from < nodeEnd) {
            const offsetInNode = from - pos
            const textAfter = text.slice(offsetInNode)

            // Check if page break starts right at cursor
            const match = textAfter.match(pageBreakRegex)
            if (match && match.index === 0) {
              deleteFrom = from
              deleteTo = from + match[0].length
              foundPageBreak = true
            }
          }
        })

        if (foundPageBreak) {
          const tr = state.tr.delete(deleteFrom, deleteTo)
          view.dispatch(tr)
          return true
        }
      }

      return false
    },
  },
}))

const githubAlerts = (editor: { use: (plugin: typeof githubAlertPlugin) => unknown }) => {
  editor.use(githubAlertPlugin)
}

const pageBreakDecorator = (editor: { use: (plugin: typeof pageBreakPlugin) => unknown }) => {
  editor.use(pageBreakPlugin)
}

function onEditorClick(event: MouseEvent) {
  const target = event.target
  if (!(target instanceof Element)) return
  if (!target.closest('.milkdown-image-block label.uploader')) return
  event.preventDefault()
  event.stopPropagation()
  props.onGalleryRequest?.()
}

async function resolveImageUrl(url: string) {
  const match = url.match(/^\.\/(.+)$/)
  if (!match) return url
  const filename = decodeURIComponent(match[1])
  const cached = objectUrls.get(filename)
  if (cached) return cached
  const image = (await getAllImages()).find((item) => item.name === filename)
  if (!image) return url
  const objectUrl = URL.createObjectURL(image.blob)
  objectUrls.set(filename, objectUrl)
  return objectUrl
}

onBeforeUnmount(() => {
  objectUrls.forEach((url) => URL.revokeObjectURL(url))
  objectUrls.clear()
})

useEditor((root) => {
  const editor = new Crepe({
    root,
    defaultValue: props.modelValue,
    featureConfigs: {
      [Crepe.Feature.ImageBlock]: {
        onUpload: async () => '',
        blockUploadButton: 'Choose from Gallery',
        inlineUploadButton: 'Choose from Gallery',
        proxyDomURL: resolveImageUrl,
      },
    },
  })
  editor.addFeature(githubAlerts)
  editor.addFeature(pageBreakDecorator)

  editor.on((listener) => {
    listener.markdownUpdated((_ctx, markdown, previous) => {
      const normalized = normalizeGitHubAlertMarkers(markdown)
      if (normalized !== previous) emit('update:modelValue', normalized)
    })
  })

  emit('editor-ready', editor)
  return editor
})
</script>

<style>
.dark .milkdown {
  --crepe-color-background: #1a1a1a;
  --crepe-color-on-background: #e6e6e6;
  --crepe-color-surface: #121212;
  --crepe-color-surface-low: #1c1c1c;
  --crepe-color-on-surface: #d1d1d1;
  --crepe-color-on-surface-variant: #a9a9a9;
  --crepe-color-outline: #757575;
  --crepe-color-primary: #b5b5b5;
  --crepe-color-secondary: #4d4d4d;
  --crepe-color-on-secondary: #d6d6d6;
  --crepe-color-inverse: #e5e5e5;
  --crepe-color-on-inverse: #2a2a2a;
  --crepe-color-inline-code: #ff6666;
  --crepe-color-error: #ff6666;
  --crepe-color-hover: #232323;
  --crepe-color-selected: #2f2f2f;
  --crepe-color-inline-area: #2b2b2b;
  --crepe-shadow-1:
    0px 1px 2px 0px rgba(255, 255, 255, 0.3),
    0px 1px 3px 1px rgba(255, 255, 255, 0.15);
  --crepe-shadow-2:
    0px 1px 2px 0px rgba(255, 255, 255, 0.3),
    0px 2px 6px 2px rgba(255, 255, 255, 0.15);
}

.milkdown .ProseMirror {
  padding: 0;
  padding-left: 90px;
  padding-right: 20px;
}

/* GitHub-style alerts. Milkdown keeps the marker and body in one paragraph. */
.milkdown .ProseMirror blockquote.markdown-alert {
  padding: 0.5rem 1rem;
  margin: 0 0 1rem;
  border-left: 0.25rem solid var(--alert-color);
  color: inherit;
}
.milkdown .ProseMirror blockquote.markdown-alert > :first-child { margin-top: 0; }
.milkdown .ProseMirror blockquote.markdown-alert > :last-child { margin-bottom: 0; }
.milkdown .ProseMirror .markdown-alert-marker {
  display: block;
  color: var(--alert-color);
  font-size: 0;
  font-weight: 500;
  line-height: 1.5;
}
.milkdown .ProseMirror .markdown-alert-marker::after {
  font-size: 1rem;
  color: var(--alert-color);
  content: var(--alert-label);
}
.milkdown .ProseMirror .markdown-alert-marker::before {
  display: inline-block;
  width: 16px;
  height: 16px;
  margin-right: 0.5rem;
  vertical-align: -0.2rem;
  background-color: var(--alert-color);
  content: '';
  -webkit-mask-image: var(--alert-icon);
  mask-image: var(--alert-icon);
  -webkit-mask-repeat: no-repeat;
  mask-repeat: no-repeat;
}
.milkdown .ProseMirror .markdown-alert-note { --alert-border: #0969da; --alert-title: #0969da; --alert-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8Zm8-6.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM6.5 7.75A.75.75 0 0 1 7.25 7h1a.75.75 0 0 1 .75.75v2.75h.25a.75.75 0 0 1 0 1.5h-2a.75.75 0 0 1 0-1.5h.25v-2h-.25a.75.75 0 0 1-.75-.75ZM8 6a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z'/%3E%3C/svg%3E"); }
.milkdown .ProseMirror .markdown-alert-tip { --alert-border: #1a7f37; --alert-title: #1a7f37; --alert-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M8 1.5c-2.363 0-4 1.69-4 3.75 0 .984.424 1.625.984 2.304l.214.253c.223.264.47.556.673.848.284.411.537.855.621 1.345a.75.75 0 0 1-1.48.25c-.041-.238-.19-.52-.441-.883a10.87 10.87 0 0 0-.591-.75l-.213-.253C3.163 7.269 2.5 6.319 2.5 5.25 2.5 2.31 4.863 0 8 0s5.5 2.31 5.5 5.25c0 1.069-.663 2.019-1.267 2.764l-.213.253c-.184.216-.396.472-.59.75-.253.363-.402.646-.443.883a.75.75 0 0 1-1.478-.25c.083-.49.336-.934.62-1.345.203-.292.45-.584.674-.848l.214-.253c.56-.679.983-1.32.983-2.304 0-2.06-1.636-3.75-4-3.75ZM5.75 12h4.5a.75.75 0 0 1 0 1.5h-4.5a.75.75 0 0 1 0-1.5ZM6 15.25a.75.75 0 0 1 .75-.75h2.5a.75.75 0 0 1 0 1.5h-2.5a.75.75 0 0 1-.75-.75Z'/%3E%3C/svg%3E"); }
.milkdown .ProseMirror .markdown-alert-important { --alert-border: #8250df; --alert-title: #8250df; --alert-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M0 1.75C0 .784.784 0 1.75 0h12.5C15.216 0 16 .784 16 1.75v9.5A1.75 1.75 0 0 1 14.25 13H8.06l-2.573 2.573A1.458 1.458 0 0 1 3 14.543V13H1.75A1.75 1.75 0 0 1 0 11.25Zm1.75-.25a.25.25 0 0 0-.25.25v9.5c0 .138.112.25.25.25h2a.75.75 0 0 1 .75.75v2.19l2.72-2.72a.749.749 0 0 1 .53-.22h6.5a.25.25 0 0 0 .25-.25v-9.5a.25.25 0 0 0-.25-.25Zm7 2.25v2.5a.75.75 0 0 1-1.5 0v-2.5a.75.75 0 0 1 1.5 0ZM9 9a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z'/%3E%3C/svg%3E"); }
.milkdown .ProseMirror .markdown-alert-warning { --alert-border: #9a6700; --alert-title: #9a6700; --alert-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M6.457 1.047c.659-1.234 2.427-1.234 3.086 0l6.082 11.378A1.75 1.75 0 0 1 14.082 15H1.918a1.75 1.75 0 0 1-1.543-2.575Zm1.763.707a.25.25 0 0 0-.44 0L1.698 13.132a.25.25 0 0 0 .22.368h12.164a.25.25 0 0 0 .22-.368Zm.53 3.996v2.5a.75.75 0 0 1-1.5 0v-2.5a.75.75 0 0 1 1.5 0ZM9 11a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z'/%3E%3C/svg%3E"); }
.milkdown .ProseMirror .markdown-alert-caution { --alert-border: #cf222e; --alert-title: #cf222e; --alert-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M4.47.22A.749.749 0 0 1 5 0h6c.199 0 .389.079.53.22l4.25 4.25c.141.141.22.331.22.53v6a.749.749 0 0 1-.22.53l-4.25 4.25A.749.749 0 0 1 11 16H5a.749.749 0 0 1-.53-.22L.22 11.53A.749.749 0 0 1 0 11V5c0-.199.079-.389.22-.53Zm.84 1.28L1.5 5.31v5.38l3.81 3.81h5.38l3.81-3.81V5.31L10.69 1.5ZM8 4a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 8 4Zm0 8a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z'/%3E%3C/svg%3E"); }
.dark .milkdown .ProseMirror .markdown-alert-note { --alert-border: #58a6ff; --alert-title: #58a6ff; }
.dark .milkdown .ProseMirror .markdown-alert-tip { --alert-border: #3fb950; --alert-title: #3fb950; }
.dark .milkdown .ProseMirror .markdown-alert-important { --alert-border: #a371f7; --alert-title: #a371f7; }
.dark .milkdown .ProseMirror .markdown-alert-warning { --alert-border: #d29922; --alert-title: #d29922; }
.dark .milkdown .ProseMirror .markdown-alert-caution { --alert-border: #f85149; --alert-title: #f85149; }

.milkdown .ProseMirror .markdown-alert-note { --alert-label: 'NOTE'; }
.milkdown .ProseMirror .markdown-alert-tip { --alert-label: 'TIP'; }
.milkdown .ProseMirror .markdown-alert-important { --alert-label: 'IMPORTANT'; }
.milkdown .ProseMirror .markdown-alert-warning { --alert-label: 'WARNING'; }
.milkdown .ProseMirror .markdown-alert-caution { --alert-label: 'CAUTION'; }

/* Keep the single color variable used by the GitHub alert layout above. */
.milkdown .ProseMirror blockquote.markdown-alert {
  --alert-color: var(--alert-border);
  padding: 0.5rem 1rem;
  margin: 0 0 1rem;
  border-left: 0.25rem solid var(--alert-color);
}

/* The alert marker and body share Milkdown's first paragraph. The inline
 * decoration turns the marker into the title row without hiding the body. */
.milkdown .ProseMirror blockquote.markdown-alert > p:first-child {
  display: block;
  min-height: 0;
  margin: 0;
  color: inherit;
  font-size: inherit;
  font-weight: inherit;
  line-height: inherit;
}
.milkdown .ProseMirror blockquote.markdown-alert > p:first-child::before {
  display: none;
  content: none;
}
.milkdown .ProseMirror blockquote.markdown-alert > :first-child { margin-top: 0; }
.milkdown .ProseMirror blockquote.markdown-alert > :last-child { margin-bottom: 0; }
.milkdown .ProseMirror .markdown-alert-marker {
  display: block;
  color: var(--alert-color);
  font-weight: 500;
  line-height: 1.5;
}
.milkdown .ProseMirror .markdown-alert-marker::before {
  display: inline-block;
  width: 16px;
  height: 16px;
  margin-right: 0.5rem;
  vertical-align: -0.2rem;
  background-color: var(--alert-color);
  content: '';
  -webkit-mask-image: var(--alert-icon);
  mask-image: var(--alert-icon);
  -webkit-mask-repeat: no-repeat;
  mask-repeat: no-repeat;
}

.milkdown .ProseMirror span[data-type="html"][data-value*="page-break-after"][data-value*="always"],
.milkdown .ProseMirror .page-break-marker {
  display: block;
  width: 100%;
  height: 1.5rem;
  margin: 1.25rem 0;
  color: transparent;
  font-size: 0;
  text-align: center;
  border-top: 1px dashed #9ca3af;
  position: relative;
}

.milkdown .ProseMirror span[data-type="html"][data-value*="page-break-after"][data-value*="always"]::after,
.milkdown .ProseMirror .page-break-marker::after {
  content: "page break";
  position: absolute;
  top: -0.7rem;
  left: 50%;
  transform: translateX(-50%);
  padding: 0 0.6rem;
  color: #9ca3af;
  background: var(--crepe-color-background, var(--bg-primary, #fff));
  font-size: 0.75rem;
  font-weight: 500;
  letter-spacing: 0.04em;
  white-space: nowrap;
}
</style>
