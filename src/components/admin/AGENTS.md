- Atmosphere analysis loads only after the existing editorial session is verified, reads public ICON-D2 data in the browser, and keeps calculations in tested lib/atmosphere.ts, because a model sounding is not an observed ascent.
- Atmosphere charts share one selected time and use log-pressure coordinates with react-zoom-pan-pinch, because moment and forecast must stay aligned and support wheel/pinch zoom.
- Atmosphere observations stay separate from the uncorrected model charts, use the existing public station readers, and show age with a tested 45-minute/50-km gate; retrieval time never claims a confirmed model run.

- Editorial tools use the tested admin-tools catalog and grouping helpers; private layout lives in site_content under admin-tools-layout and both server operations verify the existing editorial password, so sorting persists across devices without exposing settings publicly. Tool panels mount on first opening and stay mounted when collapsed to retain unsaved input; existing actions stay unchanged.

- ReportTextFields separates weather, temperature and wind only in the editor and rejoins existing forecast/day text on change; ambiguous legacy paragraphs remain intact in Weather, because published blocks and storage must not change.
