export const state: any;
export function connectionMarkup(): string;
export function readerMarkup(song: any, context: any): string;
export function shell(content: string, options?: { reading?: boolean }): string;
export function syncCloud(push: boolean, quiet: boolean, render: () => void): Promise<void>;
export function invoke(command: string, args?: any): Promise<any>;
export function dispatch(request: any): Promise<any>;
export function read(key: string): Promise<any>;
export function update(key: string, updater: (value: any) => any): Promise<any>;
