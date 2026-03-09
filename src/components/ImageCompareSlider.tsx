import { useState, useRef, MouseEvent, TouchEvent as ReactTouchEvent } from 'react';

interface Props {
    original: string;
    modified: string;
    originalLabel?: string;
    modifiedLabel?: string;
}

export default function ImageCompareSlider({ original, modified, originalLabel = 'Original', modifiedLabel = 'Modified' }: Props) {
    const [sliderPos, setSliderPos] = useState(50);
    const containerRef = useRef<HTMLDivElement>(null);

    const handleMove = (clientX: number) => {
        if (!containerRef.current) return;
        const { left, width } = containerRef.current.getBoundingClientRect();
        let pos = ((clientX - left) / width) * 100;
        pos = Math.max(0, Math.min(100, pos));
        setSliderPos(pos);
    };

    const onMouseMove = (e: MouseEvent) => {
        if (e.buttons !== 1) return;
        handleMove(e.clientX);
    };

    const onTouchMove = (e: ReactTouchEvent) => {
        handleMove(e.touches[0].clientX);
    };

    const onClick = (e: MouseEvent) => {
        handleMove(e.clientX);
    };

    return (
        <div
            ref={containerRef}
            className="compare-container"
            onMouseMove={onMouseMove}
            onTouchMove={onTouchMove}
            onClick={onClick}
        >
            <img src={original} alt={originalLabel} className="compare-img" draggable={false} />
            <div className="compare-label left" style={{ opacity: sliderPos > 20 ? 1 : 0 }}>{originalLabel}</div>

            <div className="compare-overlay" style={{ clipPath: `polygon(${sliderPos}% 0, 100% 0, 100% 100%, ${sliderPos}% 100%)` }}>
                <img src={modified} alt={modifiedLabel} className="compare-img" draggable={false} />
                <div className="compare-label right" style={{ opacity: sliderPos < 80 ? 1 : 0 }}>{modifiedLabel}</div>
            </div>

            <div className="compare-handle" style={{ left: `${sliderPos}%` }}>
                <div className="compare-handle-button">↔</div>
            </div>
        </div>
    );
}
