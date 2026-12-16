export const state: any;
export function connectionMarkup(): string;
export function syncCloud(push: boolean, quiet: boolean, render: () => void): Promise<void>;
export function invoke(command: string, args?: any): Promise<any>;
export function dispatch(request: any): Promise<any>;
export function read(key: string): Promise<any>;
export function update(key: string, updater: (value: any) => any): Promise<any>;
