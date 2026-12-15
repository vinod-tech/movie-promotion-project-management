import {Film} from 'lucide-react';
import {useEffect, useState} from 'react';

interface PosterImageProps {
  src: string;
  alt: string;
  title: string;
  className?: string;
}

export function PosterImage({
  src,
  alt,
  title,
  className = 'w-14 h-20',
}: PosterImageProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={`${className} rounded-md bg-slate-900 text-slate-200 flex flex-col items-center justify-center p-2 text-center border border-slate-200 shrink-0`}
      >
        <Film className="w-4 h-4 text-amber-500 mb-1" />
        <span className="text-[10px] leading-tight font-medium line-clamp-2">
          {title}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${className} rounded-md object-cover border border-slate-200 bg-slate-100 shrink-0`}
    />
  );
}
