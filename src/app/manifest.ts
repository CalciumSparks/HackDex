import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "HackDex · 黑客松活动聚合搜索",
    short_name: "HackDex",
    description: "一个搜索框，找到全网正在报名的黑客松。多源聚合 · 自动去重 · 来源可溯。",
    start_url: "/",
    display: "standalone",
    background_color: "#f7f6f2",
    theme_color: "#f7f6f2",
    lang: "zh-CN",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
