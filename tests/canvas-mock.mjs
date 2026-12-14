// Node 回归用 Canvas 2D 桩：不启动浏览器，只让程序化纹理/招牌的绘制路径真实执行。
export function installCanvasMock() {
  function makeContext(canvas) {
    const gradient = { addColorStop() {} };
    const target = {
      canvas,
      createLinearGradient: () => gradient,
      createRadialGradient: () => gradient,
      createPattern: () => null,
      measureText: (text) => ({ width: String(text).length * 32 }),
      getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
      putImageData() {}
    };
    return new Proxy(target, {
      get(obj, prop) {
        if (prop in obj) return obj[prop];
        return () => {};
      },
      set(obj, prop, value) {
        obj[prop] = value;
        return true;
      }
    });
  }

  globalThis.window = { devicePixelRatio: 1 };
  globalThis.document = {
    createElement(tag) {
      if (tag !== 'canvas') throw new Error(`unexpected element ${tag}`);
      const canvas = { width: 1, height: 1, style: {}, nodeName: 'CANVAS' };
      canvas.getContext = (kind) => {
        if (kind !== '2d') throw new Error(`unexpected canvas context ${kind}`);
        if (!canvas._ctx) canvas._ctx = makeContext(canvas);
        return canvas._ctx;
      };
      return canvas;
    }
  };
}
