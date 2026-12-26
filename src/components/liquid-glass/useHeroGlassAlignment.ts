import { useEffect, type RefObject } from 'react';

const position = (value: string) => {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? Math.max(0, Math.min(100, parsed)) / 100 : 0.5;
};

/**
 * Copies the hero crop into the few glass controls under the sky and tracks it on resize.
 * No frame loop: the browser composites the static, aligned layers.
 */
export default function useHeroGlassAlignment(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const page = root.current;
    if (!page) return;
    const image = page.querySelector<HTMLImageElement>('.landing-hero-art');
    if (!image) return;
    if (typeof requestAnimationFrame !== 'function') return;

    let frame = 0;
    const update = () => {
      frame = 0;
      if (!page.isConnected) return;
      const area = image.getBoundingClientRect();
      const imageStyle = getComputedStyle(image);
      const [posX = '50%', posY = '50%'] = imageStyle.objectPosition.split(' ');
      const imageRatio = (image.naturalWidth || 1472) / (image.naturalHeight || 824);
      const scale = Math.max(area.width / imageRatio, area.height);
      const width = imageRatio * scale;
      const height = scale;
      const offsetX = (area.width - width) * position(posX);
      const offsetY = (area.height - height) * position(posY);

      page.querySelectorAll<HTMLElement>('[data-glass-art]').forEach((layer) => {
        const rect = layer.getBoundingClientRect();
        const top = area.top + (imageStyle.maskImage === 'none' ? 0 : area.height * .16);
        if (rect.top < top || rect.bottom > area.bottom) {
          layer.classList.remove('is-aligned');
          return;
        }
        layer.style.setProperty('--glass-art-width', `${width}px`);
        layer.style.setProperty('--glass-art-height', `${height}px`);
        layer.style.setProperty('--glass-art-x', `${offsetX - (rect.left - area.left)}px`);
        layer.style.setProperty('--glass-art-y', `${offsetY - (rect.top - area.top)}px`);
        layer.classList.add('is-aligned');
      });
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };

    update();
    window.addEventListener('resize', schedule, { passive: true });
    document.fonts?.ready.then(schedule).catch(() => undefined);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', schedule);
    };
  }, [root]);
}
