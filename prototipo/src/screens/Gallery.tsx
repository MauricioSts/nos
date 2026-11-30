import { useMemo } from 'react';
import DomeGallery from '../rb/DomeGallery';
import { type Ctx } from '../App';

export default function Gallery({ memories, isDark }: Ctx) {
  const images = useMemo(
    () => memories.flatMap(m => m.photos.map(src => ({ src, alt: m.title }))),
    [memories]
  );
  const total = images.length;
  return (
    <>
      <div className="gallery-head">
        <div className="topbar"><span className="eyebrow">{total} fotos de {memories.length} memórias</span></div>
        <h1 className="large-title">Galeria</h1>
        <p className="eyebrow" style={{ margin: 0 }}>Gire a esfera e toque numa foto</p>
      </div>
      <div className="gallery-wrap">
        <DomeGallery
          key={isDark ? 'd' : 'l'}
          images={images}
          fit={0.62}
          minRadius={420}
          segments={26}
          overlayBlurColor={isDark ? '#000000' : '#f2f2f7'}
          imageBorderRadius="22px"
          openedImageBorderRadius="28px"
          openedImageWidth="min(82vw, 340px)"
          openedImageHeight="min(110vw, 450px)"
          grayscale={false}
        />
      </div>
    </>
  );
}
