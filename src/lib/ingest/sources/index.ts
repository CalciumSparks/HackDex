import type { SourceDef } from "../../types";
import type { RecordDraft, SourceAdapter, SourceContext } from "./types";
import * as devpost from "./devpost";
import * as dorahacks from "./dorahacks";
import * as mlh from "./mlh";
import * as devfolio from "./devfolio";
import * as unstop from "./unstop";
import * as hackertrip from "./hackertrip";
import * as hackathonweekly from "./hackathonweekly";
import * as hackathoncom from "./hackathoncom";
import * as waytoagi from "./waytoagi";
import * as hackathonradar from "./hackathonradar";
import * as ethglobal from "./ethglobal";
import * as hackclub from "./hackclub";
import * as starfield from "./starfield";
import * as awesomehackathon from "./awesomehackathon";
import * as university from "./university";
import * as articles from "./articles";

export interface SourceEntry extends SourceAdapter {
  source: SourceDef;
  fetch: (ctx: SourceContext) => Promise<RecordDraft[]>;
}

export const ADAPTERS: Record<string, SourceEntry> = {
  devpost: { source: devpost.SOURCE, fetch: devpost.fetchDevpost },
  mlh: { source: mlh.SOURCE, fetch: mlh.fetchMlh },
  devfolio: { source: devfolio.SOURCE, fetch: devfolio.fetchDevfolio },
  unstop: { source: unstop.SOURCE, fetch: unstop.fetchUnstop },
  dorahacks: { source: dorahacks.SOURCE, fetch: dorahacks.fetchDorahacks },
  hackertrip: { source: hackertrip.SOURCE, fetch: hackertrip.fetchHackertrip },
  hackathonweekly: { source: hackathonweekly.SOURCE, fetch: hackathonweekly.fetchHackathonWeekly },
  hackathoncom: { source: hackathoncom.SOURCE, fetch: hackathoncom.fetchHackathonCom },
  waytoagi: { source: waytoagi.SOURCE, fetch: waytoagi.fetchWaytoagi },
  hackathonradar: { source: hackathonradar.SOURCE, fetch: hackathonradar.fetchHackathonRadar },
  ethglobal: { source: ethglobal.SOURCE, fetch: ethglobal.fetchEthGlobal },
  hackclub: { source: hackclub.SOURCE, fetch: hackclub.fetchHackclub },
  starfield: { source: starfield.SOURCE, fetch: starfield.fetchStarfield },
  awesomehackathon: { source: awesomehackathon.SOURCE, fetch: awesomehackathon.fetchAwesomeHackathon },
  university: { source: university.SOURCE, fetch: university.fetchUniversity },
  articles: { source: articles.SOURCE, fetch: articles.fetchArticles },
};

export const ADAPTER_IDS = Object.keys(ADAPTERS);
