import type { Guide } from '../guide.model';

/**
 * Weather guides (components/08-help.md, 07-weather). Each was walked through on the mocked
 * app with exactly its permission (FE-HLP-8); T-903 adds the rest of the area's guides.
 */
export const WEATHER_GUIDES: readonly Guide[] = [
  {
    id: 'weather-alerts',
    title: 'How weather alerts are created',
    area: 'Weather',
    audience: 'Setting up',
    permission: 'weather.manage',
    summary:
      'The platform checks the weather forecast for each place you cover. When a forecast ' +
      'crosses one of your thresholds, an alert is created, waits a short time so staff can ' +
      'review it, and is then sent on WhatsApp to the members it concerns. Staff can also ' +
      'send an alert themselves.',
    before: ['whatsapp-account', 'add-places', 'add-thresholds'],
    steps: [
      {
        text:
          'In Settings, choose the WhatsApp account that sends weather alerts, how often places ' +
          'are checked ("Check every (hours)"), the night window and the Quiet hours (or "No ' +
          'quiet hours"). Under Member attributes, check the names of the contact attributes ' +
          "that hold a member's District, Taluka and Occupation. Press Save. Leave weather " +
          'alerts switched off for now.',
        link: {
          kind: 'screen',
          label: 'Weather → Setup → Settings',
          url: '/weather/setup/settings',
        },
      },
      {
        text:
          'In Levels, write the headline for each hazard and level you want to send. A level ' +
          'without a headline is not sent.',
        link: { kind: 'guide', guideId: 'level-headlines' },
      },
      {
        text: 'In Occupations, match member occupations to work settings (Outdoor, Indoor or Both).',
        link: { kind: 'guide', guideId: 'map-occupations' },
      },
      {
        text:
          'In Advisories, add an advisory for each group of members you want to reach, each with ' +
          'an approved Gujarati template of the weather WhatsApp account.',
        link: { kind: 'guide', guideId: 'add-advisories' },
      },
      {
        text:
          'Back in Settings, switch weather alerts on. From then on places are checked on ' +
          'schedule and alerts are sent automatically after their hold.',
        link: { kind: 'guide', guideId: 'switch-weather' },
      },
    ],
    notes: [
      'An alert waits for its hold time (and, unless urgent, for the night window to end) ' +
        'before it is sent automatically. While it waits, staff with "Weather: send and ' +
        'approve alerts" can approve it to send it now, or cancel it.',
      'To send an alert yourself, open Weather → Alerts and press "New staff alert" (needs ' +
        '"Weather: send and approve alerts").',
      'Alerts that are not urgent wait for the quiet hours to end before they are sent: see ' +
        '"How to set quiet hours".',
      'Weather alerts reach verified, active SEWA members only, unless "Also send weather ' +
        'alerts to contacts who are not verified SEWA members" is turned on in Settings.',
      'Where the forecast comes from (OpenWeatherMap now, IMD warnings later) is set on the ' +
        'server by whoever runs it, not in this app.',
    ],
    next: ['approve-alert'],
    screens: ['/weather/setup', '/weather/setup/:tab', '/weather/alerts'],
  },
  {
    id: 'add-places',
    title: 'How to add places',
    area: 'Weather',
    audience: 'Setting up',
    permission: 'weather.manage',
    summary:
      'Places are the districts and talukas the platform checks. A place is checked only for ' +
      'the hazards it is exposed to.',
    steps: [
      {
        text: 'Open the Places tab of Weather setup.',
        link: { kind: 'screen', label: 'Weather → Setup → Places', url: '/weather/setup/places' },
      },
      { text: 'Press "Add place".' },
      { text: 'Enter the District. Enter the Taluka, or leave it empty for the whole district.' },
      {
        text:
          'Enter the Latitude (a number from −90 to 90) and Longitude (from −180 to 180) of the ' +
          'place.',
      },
      { text: 'Optional: enter the IMD district code, used for IMD district warnings.' },
      { text: 'Leave "Active (checked and offered for alerts)" ticked, and press "Add place".' },
      {
        text:
          "In the place's row, press Exposure, tick the hazards this place is exposed to, and " +
          'press "Save exposure". Alerts and checks cover only the hazards ticked here.',
      },
    ],
    notes: [
      'If the district and taluka already exist, the form says so: edit the existing place ' +
        'instead.',
      'Deleting a place that has history switches it off instead.',
    ],
    next: ['add-thresholds'],
    screens: ['/weather/setup/places'],
  },
  {
    id: 'add-thresholds',
    title: 'How to add thresholds',
    area: 'Weather',
    audience: 'Setting up',
    permission: 'weather.manage',
    summary:
      'A threshold says when a forecast is serious enough to raise an alert, for example ' +
      '"Orange when max temperature ≥ 43.0 °C for 2 days in a row". Thresholds exist for ' +
      'heatwave, cold wave and heavy rainfall.',
    before: ['add-places'],
    steps: [
      {
        text: 'Open the Thresholds tab of Weather setup.',
        link: {
          kind: 'screen',
          label: 'Weather → Setup → Thresholds',
          url: '/weather/setup/thresholds',
        },
      },
      { text: 'Press "Add threshold".' },
      { text: 'Choose the Hazard and the Level (Yellow, Orange or Red).' },
      {
        text:
          'Choose a Place, or "Default for all places". Only places exposed to the hazard are ' +
          'offered.',
      },
      {
        text:
          'Choose the Metric (Max temperature (°C), Min temperature (°C) or Rain in 24 hours ' +
          '(mm)), the Comparison (at least or at most), the Value and the Days in a row (1 to 5).',
      },
      { text: 'Press "Add threshold". The threshold is listed as a sentence you can read back.' },
    ],
    notes: [
      'A threshold for one place replaces the default threshold of the same hazard and level, ' +
        'for that place only.',
      'Hazard and place cannot be changed later: delete the threshold and add it again. The ' +
        'form shows the threshold as a sentence while you type.',
    ],
    next: ['weather-alerts'],
    screens: ['/weather/setup/thresholds'],
  },
  {
    id: 'level-headlines',
    title: 'How to write level headlines',
    area: 'Weather',
    audience: 'Setting up',
    permission: 'weather.manage',
    summary:
      'Each hazard and level (Yellow, Orange, Red) has a short Gujarati headline that starts ' +
      'the alert, and says whether it is urgent and how long the alert waits before it is sent.',
    steps: [
      {
        text: 'Open the Levels tab of Weather setup. It lists every hazard with each level.',
        link: { kind: 'screen', label: 'Weather → Setup → Levels', url: '/weather/setup/levels' },
      },
      {
        text:
          'In the Headline of a row, type the headline in Gujarati. The counter shows how many ' +
          'characters are used out of 60; a row without a headline shows "Not sent".',
      },
      {
        text:
          'Tick Urgent for a level that must not wait for the night window, and set the Hold ' +
          'minutes: how long the alert waits for review before it is sent automatically.',
      },
      {
        text: 'Press "Save all". Every row is saved together; rows without a headline are left out.',
      },
    ],
    notes: [
      'An alert waits for its hold time (and, unless urgent, for the night window to end) ' +
        'before it is sent automatically.',
      'A new row gets 60 hold minutes, or 15 when you tick Urgent.',
    ],
    next: ['add-advisories'],
    screens: ['/weather/setup/levels'],
  },
  {
    id: 'map-occupations',
    title: 'How to map occupations',
    area: 'Weather',
    audience: 'Setting up',
    permission: 'weather.manage',
    summary:
      "Advisories can be aimed at a work setting. This table says which members' occupations " +
      'are outdoor, indoor or both.',
    steps: [
      {
        text: 'Open the Occupations tab of Weather setup.',
        link: {
          kind: 'screen',
          label: 'Weather → Setup → Occupations',
          url: '/weather/setup/occupations',
        },
      },
      {
        text:
          'Press "+ Add row", type an occupation exactly as members have it, and choose its Work ' +
          'setting: Outdoor, Indoor or Both.',
      },
      { text: 'Repeat for each occupation, then press "Save all".' },
    ],
    notes: [
      "Each value is matched to the members' occupation attribute, ignoring case. An " +
        'occupation may appear only once.',
      'Members whose occupation is missing or not in the table receive the advisories for ' +
        '"Members with no mapped occupation".',
    ],
    next: ['add-advisories'],
    screens: ['/weather/setup/occupations'],
  },
  {
    id: 'add-advisories',
    title: 'How to add advisories',
    area: 'Weather',
    audience: 'Setting up',
    permission: 'weather.manage',
    summary:
      'An advisory is the WhatsApp message one group of members receives for a hazard, for ' +
      'example outdoor workers during a heatwave. A member receives every advisory that matches.',
    before: ['map-occupations'],
    steps: [
      {
        text:
          'Check that Settings names the weather WhatsApp account; templates are offered only ' +
          'from it.',
        link: {
          kind: 'screen',
          label: 'Weather → Setup → Settings',
          url: '/weather/setup/settings',
        },
      },
      {
        text: 'Open the Advisories tab and press "Add advisory".',
        link: {
          kind: 'screen',
          label: 'Weather → Setup → Advisories',
          url: '/weather/setup/advisories',
        },
      },
      { text: 'Choose the Hazard and enter a Name.' },
      {
        text:
          'Choose the Template. Only approved Gujarati (gu) templates of the weather account are ' +
          'offered; if the one you need is missing, create it in Templates and wait until ' +
          'WhatsApp approves it.',
      },
      {
        text:
          'Under Target, choose who receives it: "By work setting" (tick Outdoor, Indoor or ' +
          'Both), "By occupation" (choose occupations from the occupation mapping), or "Members ' +
          'with no mapped occupation".',
      },
      {
        text: 'Leave "Enabled (used by the next alerts)" ticked and press "Add advisory".',
      },
    ],
    notes: [
      'Marketing templates cost more and members can block them; prefer a utility template. ' +
        'The form warns you when you choose one.',
      'The hazard cannot be changed later. To stop using an advisory, press Disable in its row; ' +
        'Enable turns it back on.',
      'If you can see SEWA content, "SEWA content" links the advisory to an advisory item: ' +
        'type its title and choose it. For 7 days after an alert, the assistant also uses ' +
        "that content to answer members' questions.",
    ],
    next: ['switch-weather'],
    screens: ['/weather/setup/advisories'],
  },
  {
    id: 'switch-weather',
    title: 'How to switch weather alerts on or off',
    area: 'Weather',
    audience: 'Setting up',
    permission: 'weather.manage',
    summary:
      'When weather alerts are on, places are checked on schedule and alerts are sent ' +
      'automatically after their hold. When off, nothing is checked or sent automatically.',
    before: ['weather-alerts'],
    steps: [
      {
        text: 'Open the Settings tab of Weather setup. "Weather alerts:" says whether they are on.',
        link: {
          kind: 'screen',
          label: 'Weather → Setup → Settings',
          url: '/weather/setup/settings',
        },
      },
      { text: 'Press "Switch on…" (or "Switch off…").' },
      {
        text:
          'Read what will happen, type ON (or OFF) in the box, and press "Switch on" (or ' +
          '"Switch off").',
      },
    ],
    notes: [
      'While switched off, alerts already waiting to send stay waiting; nothing is sent ' +
        'automatically.',
    ],
    screens: ['/weather/setup/settings'],
  },
  {
    id: 'set-quiet-hours',
    title: 'How to set quiet hours',
    area: 'Weather',
    audience: 'Setting up',
    permission: 'weather.manage',
    summary:
      'Quiet hours keep weather alerts that are not urgent from reaching members at night: an ' +
      'alert that is ready during them starts sending when they end.',
    before: ['weather-alerts'],
    steps: [
      {
        text: 'Open the Settings tab of Weather setup.',
        link: {
          kind: 'screen',
          label: 'Weather → Setup → Settings',
          url: '/weather/setup/settings',
        },
      },
      {
        text:
          'Under Quiet hours, clear "No quiet hours" and enter "Quiet from" and "Quiet until" in ' +
          'India time (23:00 to 06:00 is offered). Hours that cross midnight show "— next day".',
      },
      { text: 'Press Save.' },
    ],
    notes: [
      'Urgent levels send at any hour. Staff alerts that are not urgent wait too.',
      'Changing the hours moves alerts that are still waiting.',
      'The night window is different: it only delays the automatic approval of held alerts. ' +
        'The Settings tab explains both side by side.',
      'To have no quiet hours, tick "No quiet hours" and press Save.',
    ],
    next: ['send-during-quiet-hours'],
    screens: ['/weather/setup/settings'],
  },
  {
    id: 'approve-alert',
    title: 'How to approve or cancel a waiting weather alert',
    area: 'Weather',
    audience: 'Everyday tasks',
    permission: 'weather.trigger',
    summary:
      'Before an alert is sent automatically it waits for a short time. While it waits you can ' +
      'send it at once or stop it.',
    steps: [
      {
        text:
          'Open Weather → Alerts. Alerts that are about to go out are under "Waiting to send", ' +
          'with the time they will be sent.',
        link: { kind: 'screen', label: 'Weather → Alerts', url: '/weather/alerts' },
      },
      {
        text:
          'To send one now, press Approve in its row, check the hazard, level and number of ' +
          'places in the question, and press "Send now".',
      },
      {
        text: 'To stop one, press Cancel in its row, enter the Reason, and press "Cancel alert".',
      },
    ],
    notes: [
      'An alert marked "night hold" waits until the night window ends, unless you approve it.',
      'An approved alert can still wait for the quiet hours to end; "How to send an alert ' +
        'during quiet hours" says how to send it at once.',
      'The menu shows how many alerts are waiting, so you can see them from any page.',
    ],
    screens: ['/weather/alerts', '/weather/alerts/:alertId'],
  },
  {
    id: 'send-during-quiet-hours',
    title: 'How to send an alert during quiet hours',
    area: 'Weather',
    audience: 'Everyday tasks',
    permission: 'weather.trigger',
    summary:
      'An alert that is ready during the quiet hours waits for them to end. When members must ' +
      'get it at once, send it now.',
    steps: [
      {
        text:
          'Open Weather → Alerts. In "All alerts", an alert that waits says "Waiting for quiet ' +
          'hours to end" with the time it will be sent. Open it.',
        link: { kind: 'screen', label: 'Weather → Alerts', url: '/weather/alerts' },
      },
      { text: 'Press "Send now".' },
      {
        text:
          'Read the question, which names the quiet hours, and press "Send now". The alert ' +
          'starts sending.',
      },
    ],
    notes: [
      'Once the waiting time has passed, the alert says "Sending" and goes out by itself.',
      'If the alert changed in the meantime, the page says so and shows it again.',
    ],
    screens: ['/weather/alerts', '/weather/alerts/:alertId'],
  },
  {
    id: 'send-staff-alert',
    title: 'How to send a staff alert',
    area: 'Weather',
    audience: 'Everyday tasks',
    permission: 'weather.trigger',
    summary:
      'Send a weather alert yourself, for places you choose, for example when you hear of a ' +
      'flood before any forecast shows it. You see who would receive it before you send.',
    steps: [
      {
        text: 'Open Weather → Alerts and press "New staff alert".',
        link: { kind: 'screen', label: 'Weather → Alerts', url: '/weather/alerts' },
      },
      { text: 'Choose the Hazard and the Level.' },
      {
        text:
          'Under Places, tick the places (only places exposed to the hazard are listed). Use ' +
          '"Search places" and "Select all shown" for many places; at most 500.',
      },
      {
        text: "Enter the Duration (hours), from 1 to 720: how long the alert's events stay open.",
      },
      {
        text:
          'Press Preview. Check the changes per place, the headline (from Levels), each ' +
          'advisory with its members and template, and about how many members will receive a ' +
          'message.',
      },
      {
        text:
          'Press "Send now" and confirm with "Send now". The alert\'s page opens. To change ' +
          'something first, press Edit.',
      },
    ],
    notes: [
      'Any change to the form clears the preview; preview again before sending.',
      'If every place already has an open alert at this level or higher, no new alert is ' +
        'created and the form says so.',
      'While weather alerts are switched off you can preview, but not send.',
    ],
    screens: ['/weather/alerts', '/weather/alerts/new'],
  },
  {
    id: 'close-event',
    title: 'How to close a weather event early',
    area: 'Weather',
    audience: 'Everyday tasks',
    permission: 'weather.trigger',
    summary:
      'An event is one hazard at one place. It ends by itself; close it early when the danger ' +
      'is over or it was raised by mistake.',
    steps: [
      {
        text: 'Open Weather → Events. The list shows open events; choose Ended or All under Open to see others.',
        link: { kind: 'screen', label: 'Weather → Events', url: '/weather/events' },
      },
      { text: 'Open the event by its hazard.' },
      {
        text:
          'Press "Close event…". The question lists the alerts waiting to send that lose this ' +
          'place, with their number of places before and after.',
      },
      { text: 'Press "Close event" to confirm, or Back to keep it open.' },
    ],
    notes: [
      'An alert left with no places is cancelled. A later forecast crossing opens a new event.',
    ],
    screens: ['/weather/events', '/weather/events/:eventId'],
  },
  {
    id: 'read-checks',
    title: 'How to read weather checks',
    area: 'Weather',
    audience: 'Everyday tasks',
    permission: 'weather.read',
    summary:
      'Each check is one look at the forecast (or an IMD warning) for one hazard at one place, ' +
      'and says whether a threshold was crossed.',
    steps: [
      {
        text: 'Open Weather → Checks. Use Hazard, Place and Result to narrow the list.',
        link: { kind: 'screen', label: 'Weather → Checks', url: '/weather/checks' },
      },
      {
        text:
          'Result says what happened: "Threshold crossed", "Below thresholds", "Check failed" ' +
          'or "Not checked".',
      },
      {
        text:
          'Press the time of a check to see it beside the list: for a forecast, the Max °C, Min ' +
          "°C and Rain mm of each day and each level's threshold and result; for IMD, the " +
          'colour and warning codes of each day. Press Close when done.',
      },
    ],
    notes: ['Places are checked on the schedule set in Weather setup → Settings.'],
    screens: ['/weather/checks'],
  },
];
