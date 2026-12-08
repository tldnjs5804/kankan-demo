import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // better-sqlite3는 네이티브 모듈이라 번들하지 않고 Node가 직접 require 하도록 둔다
  serverExternalPackages: ['better-sqlite3'],
};

export default nextConfig;
