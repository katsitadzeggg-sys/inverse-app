// inferencejs ships types its package.json "exports" does not point to.
declare module 'inferencejs' {
  export class InferenceEngine {
    startWorkerByModelId(
      modelId: string,
      publishableKey: string,
      options?: { scoreThreshold?: number; maxNumBoxes?: number; iouThreshold?: number }[],
    ): Promise<string>;
    infer(workerId: string, img: ImageBitmap): Promise<unknown>;
    stopWorker(workerId: string): Promise<boolean>;
  }
}
