import {
  classifyLinkPath, DraggableImage, FenceCodeBlock, FenceMathBlock, HoverCard,
  IconLoadingOutlineRegular, ImageLightbox, LinkIconMedium, useMarkdownDelegate,
  type MarkdownFileMentions,
} from '@deepseek-ai/dsh-client-ui-primitives';
import type { Element, ElementContent } from 'hast';
import {
  type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode,
  useCallback, useRef, useState,
} from 'react';
import type { Components } from 'hast-util-to-jsx-runtime';

import {
  readStreamInlineCodeBirth, STREAM_FADE_DURATION, useStreamdownBlockFade, useStreamdownBlockState,
} from '../streamdown/index.ts';
import { useCodeFade } from './codeFade.ts';
import { InLinkProvider, useInLink, useMarkdownEnv } from './env.ts';
import {
  freshImageUrl, imageSource, inlineCodeHttpUrl, nextImageLoad, normalizeUri, parseFileLink, fileMediaUrl,
  sanitizeUrl,
  type FileLink,
} from './links.ts';
import { MathView } from './math.tsx';
import { WIDE_TABLE_PROPERTY } from './plugins.ts';

/** Class names of the ported host Markdown sheet (see styles.ts). */
export const md = {
  root: 'dsh-sd-md',
  linkIcon: 'dsh-sd-link-icon',
  tableScroll: 'dsh-sd-table-scroll',
  tableFill: 'dsh-sd-table-fill',
  imageAlt: 'dsh-sd-image-alt',
  image: 'dsh-sd-image',
  imageButton: 'dsh-sd-image-button',
  fileMention: 'dsh-sd-file-mention',
  fileLink: 'dsh-sd-file-link',
  fenceSeat: 'dsh-sd-fence-seat',
  previewName: 'dsh-sd-preview-name',
  previewFrame: 'dsh-sd-preview-frame',
  previewImage: 'dsh-sd-preview-image',
  previewStatus: 'dsh-sd-preview-status',
} as const;

const INCOMPLETE_LINK = 'streamdown:incomplete-link';

interface HastProps {
  node?: Element | undefined;
  children?: ReactNode;
}

function classList(node: Element | undefined): string[] {
  const value = node?.properties.className;
  return Array.isArray(value) ? value.map(String) : [];
}

function hastText(node: Element | ElementContent | undefined): string {
  if (node === undefined) return '';
  if (node.type === 'text') return node.value;
  if (node.type !== 'element') return '';
  return node.children.map(hastText).join('');
}

/** Keep incremental rendering until the displayed tail has drained, not just until upstream stops. */
function useBlockStreaming(): boolean {
  return useStreamdownBlockState() === 'streaming';
}

function Pre({ node }: HastProps) {
  const env = useMarkdownEnv();
  const delegate = useMarkdownDelegate();
  const streaming = useBlockStreaming();
  const codeElement = node?.children.find(
    (child): child is Element => child.type === 'element' && child.tagName === 'code',
  );
  const classes = classList(codeElement);
  const raw = hastText(codeElement);
  const fadeRef = useCodeFade(useStreamdownBlockFade(), raw);
  if (classes.includes('math-display')) return <MathView value={raw} display streaming={streaming} />;
  const language = classes.find((name) => name.startsWith('language-'))?.slice('language-'.length);
  if (raw === '') return <pre><code className={language === undefined ? undefined : `language-${language}`} /></pre>;
  const code = raw.endsWith('\n') ? raw.slice(0, -1) : raw;
  const lang = language === undefined ? undefined : /^[\w-]+/.exec(language)?.[0];
  const normalizedLang = lang?.toLowerCase() ?? '';
  if (lang !== undefined && delegate.renderCode !== undefined) {
    const rawMeta = (codeElement?.data as { meta?: unknown } | undefined)?.meta;
    const meta = typeof rawMeta === 'string' ? rawMeta : undefined;
    return (
      <div ref={fadeRef} className={md.fenceSeat}>
        {delegate.renderCode({ lang: normalizedLang, code, streaming, meta })}
      </div>
    );
  }
  const defaultBlock = normalizedLang === 'math' && !streaming
    ? <FenceMathBlock code={code} />
    : <FenceCodeBlock lang={lang} code={code} streaming={streaming} labels={env.labels.code} />;
  return <div ref={fadeRef} className={md.fenceSeat}>{defaultBlock}</div>;
}

/** The host's guard (0.4): a click that ends a text selection, or repeats, does not follow the link. */
function useSelectionClickGuard() {
  const origin = useRef<{ x: number; y: number } | null>(null);
  const onPointerDown = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    origin.current = event.button === 0 ? { x: event.clientX, y: event.clientY } : null;
  }, []);
  const suppressed = useCallback((event: ReactMouseEvent<HTMLElement>): boolean => {
    const start = origin.current;
    origin.current = null;
    if (event.detail > 1) return true;
    if (event.detail === 0) return false;
    if (start !== null && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4) return true;
    return event.currentTarget.ownerDocument.getSelection()?.isCollapsed === false;
  }, []);
  return { onPointerDown, suppressed };
}

function FileMentionButton({ path, mention, children }: {
  path: string;
  mention: NonNullable<ReturnType<MarkdownFileMentions['resolve']>>;
  children: ReactNode;
}) {
  const { onPointerDown, suppressed } = useSelectionClickGuard();
  return (
    <button
      type="button"
      className={md.fileMention}
      title={mention.title}
      aria-label={mention.label}
      onPointerDown={onPointerDown}
      onClick={(event) => {
        if (!suppressed(event)) mention.open();
      }}
      {...mention.contextMenuProps}
    >
      <LinkIconMedium kind={classifyLinkPath(path)} className={md.linkIcon} />
      {children}
    </button>
  );
}

function Code({ node, children }: HastProps) {
  const env = useMarkdownEnv();
  const inLink = useInLink();
  const streaming = useBlockStreaming();
  const delayRef = useRef<{ birth: number; style: CSSProperties | null } | null>(null);
  const value = hastText(node);
  if (classList(node).includes('math-inline')) return <MathView value={value} display={false} streaming={streaming} />;
  const birth = readStreamInlineCodeBirth(node);
  let codeClass: string | undefined;
  let codeStyle: CSSProperties | undefined;
  if (birth !== undefined) {
    if (delayRef.current?.birth !== birth) {
      const elapsed = performance.now() - birth;
      delayRef.current = {
        birth,
        style: elapsed >= STREAM_FADE_DURATION ? null : { animationDelay: `${-elapsed}ms` },
      };
    }
    if (delayRef.current.style !== null) {
      codeClass = 'stream-char';
      codeStyle = delayRef.current.style;
    }
  }
  const content = children ?? value;
  const href = inlineCodeHttpUrl(value);
  if (href !== undefined) return <code className={codeClass} style={codeStyle}><SafeLink href={href} glyph>{content}</SafeLink></code>;
  const mention = inLink ? undefined : env.mentions?.resolve(value);
  if (mention === undefined) return <code className={codeClass} style={codeStyle}>{content}</code>;
  return (
    <code className={codeClass} style={codeStyle}>
      <FileMentionButton path={value} mention={mention}>{content}</FileMentionButton>
    </code>
  );
}

// Context menus, external-link destination, and file-image previews come from
// the MarkdownDelegateProvider ui-chat mounts around the chat flow.
function SafeLink({ href, glyph, children }: { href: string; glyph: boolean; children: ReactNode }) {
  const { openExternalLink, getTriggerProps } = useMarkdownDelegate();
  const { onPointerDown, suppressed } = useSelectionClickGuard();
  const safe = sanitizeUrl(href);
  if (safe === '') return <>{children}</>;
  const external = ['http:', 'https:'].includes(new URL(safe).protocol);
  const open = external ? openExternalLink : undefined;
  return (
    <a
      href={safe}
      draggable={glyph ? false : undefined}
      {...(external ? getTriggerProps?.({ kind: 'url', url: safe }) : {})}
      {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
      onPointerDown={onPointerDown}
      onDragStart={(event) => {
        // Dragging selects the link text; pictures inside a link stay draggable.
        if (!(event.target instanceof HTMLImageElement)) event.preventDefault();
      }}
      onClick={(event) => {
        if (suppressed(event)) {
          event.preventDefault();
          return;
        }
        // Modified clicks keep the browser's own behavior.
        if (open === undefined || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        open(safe);
      }}
    >
      {glyph && <LinkIconMedium kind="url" href={safe} className={md.linkIcon} />}
      {children}
    </a>
  );
}

function FileImagePreview({ src, alt, loadingLabel, failedLabel }: {
  src: string;
  alt: string;
  loadingLabel: string;
  failedLabel: string;
}) {
  return <FileImagePreviewInner key={src} src={src} alt={alt} loadingLabel={loadingLabel} failedLabel={failedLabel} />;
}

function FileImagePreviewInner({ src, alt, loadingLabel, failedLabel }: {
  src: string;
  alt: string;
  loadingLabel: string;
  failedLabel: string;
}) {
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  return (
    <span className={md.previewFrame}>
      {state !== 'failed' && (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className={md.previewImage}
          data-ready={state === 'ready' || undefined}
          onLoad={() => {
            setState('ready');
          }}
          onError={() => {
            setState('failed');
          }}
        />
      )}
      {state !== 'ready' && (
        <span className={md.previewStatus} role="status">
          {state === 'loading' && <IconLoadingOutlineRegular size={16} />}
          <span>{state === 'loading' ? loadingLabel : failedLabel}</span>
        </span>
      )}
    </span>
  );
}

function FileLinkButton({ file, glyph, children }: { file: FileLink; glyph: boolean; children: ReactNode }) {
  const { openFile: envOpenFile, resolvePath, imageLabels } = useMarkdownEnv();
  const { openFile: delegateOpenFile, fileImages, getTriggerProps } = useMarkdownDelegate();
  const [load] = useState(nextImageLoad);
  const { onPointerDown, suppressed } = useSelectionClickGuard();
  const openFile = delegateOpenFile ?? envOpenFile;
  if (openFile === undefined) return <>{children}</>;
  const previewable = glyph && classifyLinkPath(file.path) === 'image';
  const resolved = !previewable
    ? undefined
    : fileImages !== undefined
      ? fileImages.resolve(file.path)
      : fileMediaUrl(document.baseURI, resolvePath(file.path));
  const src = resolved === undefined ? undefined : freshImageUrl(resolved, load);
  const labels = fileImages?.labels ?? imageLabels;
  const anchor = (
    <button
      type="button"
      className={`${md.fileMention} ${md.fileLink}`}
      // DSH 0.4 leaves buttons out of quoted text unless they carry this mark; the quote then shows the path.
      data-ref-chip=""
      title={src === undefined ? file.path : undefined}
      {...getTriggerProps?.({ kind: 'file', ...file })}
      onPointerDown={onPointerDown}
      onClick={(event) => {
        if (suppressed(event)) return;
        if (file.line === undefined) openFile(file.path);
        else openFile(file.path, { line: file.line });
      }}
    >
      {glyph && <LinkIconMedium kind={classifyLinkPath(file.path)} className={md.linkIcon} />}
      {children}
    </button>
  );
  if (src === undefined) return anchor;
  return (
    <HoverCard
      inline
      anchor={anchor}
      content={(
        <>
          <FileImagePreview src={src} alt={file.path} loadingLabel={labels.loading} failedLabel={labels.failed} />
          <span className={md.previewName}>{file.path.split(/[\\/]/u).pop()}</span>
        </>
      )}
    />
  );
}

function Anchor({ node, href, children }: HastProps & { href?: string | undefined }) {
  const url = href ?? '';
  // Anchors around pictures (badges, thumbnails) skip the leading glyph.
  const elements = node?.children.filter((child): child is Element => child.type === 'element') ?? [];
  const glyph = !(elements.length > 0 && elements.length === node?.children.length && elements.every((child) => child.tagName === 'img'));
  const content = <InLinkProvider value>{children}</InLinkProvider>;
  // remend completes a half-written `[text](` to this marker; keep the link
  // look (glyph included) so the finished link does not shift the line.
  if (url === INCOMPLETE_LINK) {
    return <a aria-disabled="true">{glyph && <LinkIconMedium kind="url" className={md.linkIcon} />}{content}</a>;
  }
  const file = parseFileLink(url);
  if (file !== undefined) return <FileLinkButton file={file} glyph={glyph}>{content}</FileLinkButton>;
  return <SafeLink href={normalizeUri(url)} glyph={glyph}>{content}</SafeLink>;
}

function Image({ src, alt }: HastProps & { src?: string | undefined; alt?: string | undefined }) {
  const { resolvePath } = useMarkdownEnv();
  const { fileImages } = useMarkdownDelegate();
  const streaming = useBlockStreaming();
  const inLink = useInLink();
  const [load] = useState(nextImageLoad);
  const destination = src ?? '';
  const file = streaming ? undefined : parseFileLink(destination);
  const resolved = file === undefined
    ? undefined
    : fileImages !== undefined
      ? fileImages.resolve(file.path)
      : fileMediaUrl(document.baseURI, resolvePath(file.path));
  const source = resolved === undefined ? imageSource(destination, load) : freshImageUrl(resolved, load);
  if (source === undefined) return <span className={md.imageAlt}>{alt ?? ''}</span>;
  return <LoadedImage key={source} src={source} alt={alt ?? ''} destination={destination} inLink={inLink} />;
}

function LoadedImage({ src, alt, destination, inLink }: { src: string; alt: string; destination: string; inLink: boolean }) {
  const { imageLabels } = useMarkdownEnv();
  const { fileImages, getTriggerProps } = useMarkdownDelegate();
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => {
    setOpen(false);
  }, []);
  const preview = !inLink;
  const labels = fileImages?.labels ?? imageLabels;
  if (failed) {
    return <span className={md.imageAlt}>{preview ? `${labels.failed} · ` : ''}{alt || destination}</span>;
  }
  const file = parseFileLink(destination);
  const contextMenuProps = getTriggerProps?.({ kind: 'image', url: src, ...(file === undefined ? {} : { path: file.path }) });
  const imageProps = {
    className: md.image,
    src,
    alt,
    onError: () => {
      setFailed(true);
    },
    loading: 'lazy' as const,
    decoding: 'async' as const,
    referrerPolicy: 'no-referrer' as const,
  };
  if (!preview) return <img {...imageProps} {...contextMenuProps} />;
  const localFileName = file?.path.split(/[\\/]/u).at(-1);
  const urlFileName = destination.split('/').at(-1)?.split(/[?#]/u)[0];
  const exportName = localFileName || urlFileName || 'image';
  const img = fileImages === undefined ? (
    <img {...imageProps} />
  ) : (
    <DraggableImage
      fileDrag={fileImages.fileDrag}
      {...imageProps}
      resourceAddress={file === undefined ? undefined : fileImages.resourceAddress?.(file.path)}
      name={exportName}
    />
  );
  return (
    <>
      <button
        type="button"
        className={md.imageButton}
        title={labels.open}
        {...contextMenuProps}
        aria-label={alt ? `${labels.open}: ${alt}` : labels.open}
        onClick={() => {
          setOpen(true);
        }}
      >
        {img}
      </button>
      {open && <ImageLightbox src={src} alt={alt} labels={labels} onClose={close} contextMenuProps={contextMenuProps} />}
    </>
  );
}

function Table({ node, children }: HastProps) {
  const wide = node?.properties[WIDE_TABLE_PROPERTY] === true;
  return (
    <div className={`${md.tableScroll} ${wide ? 'md-table-wide' : md.tableFill}`} tabIndex={wide ? 0 : undefined}>
      <table>{children}</table>
    </div>
  );
}

/** Host-equivalent renderers for the elements the default hast mapping does not cover. */
export const components: Partial<Components> = {
  a: Anchor,
  code: Code,
  img: Image,
  pre: Pre,
  table: Table,
};
