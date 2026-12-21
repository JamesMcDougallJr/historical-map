// robots.txt (plan 67): generated, not hand-edited. The policy lives in
// lib/discoverability robotsRules so the verify script can check it; this
// route only supplies the absolute site base for the sitemap index URL.

import type { MetadataRoute } from "next";
import { robotsRules } from "../lib/discoverability";
import { siteBase } from "../lib/year-pages";

export default function robots(): MetadataRoute.Robots {
  return robotsRules(siteBase());
}
