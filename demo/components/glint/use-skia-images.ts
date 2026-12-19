import { useEffect, useState } from "react";
import { Image as RNImage } from "react-native";
import { Skia, type SkImage } from "@shopify/react-native-skia";

/**
 * Loads images for Skia shaders. Every url is downloaded and decoded once and
 * shared, so several components (or a slider flipping back and forth) never
 * decode the same picture twice.
 *
 * Accepts remote urls (string) or `require()`d assets (number).
 *
 * Dependencies: @shopify/react-native-skia
 */

export type ImageSource = string | number;

const cache = new Map<string, Promise<SkImage | null>>();

export function loadSkImage(source: ImageSource): Promise<SkImage | null> {
  const uri = typeof source === "number" ? RNImage.resolveAssetSource(source)?.uri : source;
  if (!uri) return Promise.resolve(null);
  let p = cache.get(uri);
  if (!p) {
    p = Skia.Data.fromURI(uri)
      .then((d) => Skia.Image.MakeImageFromEncoded(d))
      .catch(() => null);
    cache.set(uri, p);
  }
  return p;
}

export function useSkImage(source: ImageSource): SkImage | null {
  const [img, setImg] = useState<SkImage | null>(null);
  useEffect(() => {
    let live = true;
    loadSkImage(source).then((i) => live && setImg(i));
    return () => {
      live = false;
    };
  }, [source]);
  return img;
}

export function useSkImages(sources: readonly ImageSource[]): (SkImage | null)[] {
  const [imgs, setImgs] = useState<(SkImage | null)[]>(() => sources.map(() => null));
  useEffect(() => {
    let live = true;
    Promise.all(sources.map(loadSkImage)).then((r) => live && setImgs(r));
    return () => {
      live = false;
    };
  }, [sources]);
  return imgs;
}
