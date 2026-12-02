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
          'are checked ("Check every (hours)") and the night window. Under Member attributes, ' +
          "check the names of the contact attributes that hold a member's District, Taluka and " +
          'Occupation. Press Save. Leave weather alerts switched off for now.',
        link: {
          kind: 'screen',
          label: 'Weather → Setup → Settings',
          url: '/weather/setup/settings',
        },
      },
      {
        text:
          'In Levels, write the headline for each hazard and level you want to send, and choose ' +
          'which are Urgent and the Hold minutes (how long an alert waits before it is sent). A ' +
          'level without a headline is not sent. Press "Save all".',
        link: { kind: 'screen', label: 'Weather → Setup → Levels', url: '/weather/setup/levels' },
      },
      {
        text:
          'In Occupations, press "+ Add row" for each occupation your members have, choose its ' +
          'work setting (Outdoor, Indoor or Both), and press "Save all". Values are matched to ' +
          "the members' occupation ignoring case.",
        link: {
          kind: 'screen',
          label: 'Weather → Setup → Occupations',
          url: '/weather/setup/occupations',
        },
      },
      {
        text:
          'In Advisories, press "Add advisory" for each group of members you want to reach: ' +
          'choose the Hazard, enter a Name, choose the Template and the Target (By work setting, ' +
          'By occupation, or Members with no mapped occupation), and press "Add advisory". The ' +
          'template must be an approved Gujarati (gu) template of the weather WhatsApp account; ' +
          'if none is offered, create one in Templates and wait until WhatsApp approves it.',
        link: {
          kind: 'screen',
          label: 'Weather → Setup → Advisories',
          url: '/weather/setup/advisories',
        },
      },
      {
        text:
          'Back in Settings, press "Switch on…", type ON and confirm. From now on places are ' +
          'checked on schedule and alerts are sent automatically after their hold.',
        link: {
          kind: 'screen',
          label: 'Weather → Setup → Settings',
          url: '/weather/setup/settings',
        },
      },
    ],
    notes: [
      'An alert waits for its hold time (and, unless urgent, for the night window to end) ' +
        'before it is sent automatically. While it waits, staff with "Weather: send and ' +
        'approve alerts" can approve it to send it now, or cancel it.',
      'To send an alert yourself, open Weather → Alerts and press "New staff alert" (needs ' +
        '"Weather: send and approve alerts").',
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
      'The menu shows how many alerts are waiting, so you can see them from any page.',
    ],
    screens: ['/weather/alerts', '/weather/alerts/:alertId'],
  },
];
