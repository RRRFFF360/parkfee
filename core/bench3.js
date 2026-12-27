// 第三批：修完第二批后才出的题，只用来报告没见过的写法的真实水平
export const FINAL = [
  { n: 'Library', rows: [['CITY LIBRARY GARAGE'], ['First 90 minutes', 'FREE'], ['Each half hour after', '$1.50'], ['Day maximum', '$14.00']], fees: { 1: 0, 1.9: 1.5, 2.9: 4.5, 11: 14 } },
  { n: 'Colon lines', rows: [['1 Hour: $7'], ['2 Hours: $12'], ['3 Hours: $16'], ['12 Hours: $24'], ['24 Hours: $34']], fees: { 0.5: 7, 1.5: 12, 2.5: 16, 8: 24, 13: 34 } },
  { n: 'Thereafter', rows: [['$3 for the first 30 minutes'], ['$2 for each 15 minutes thereafter'], ['$26 maximum per 24 hours']], fees: { 0.4: 3, 0.9: 7, 10: 26 } },
  { n: 'Weekday window', rows: [['MONDAY - FRIDAY'], ['0 - 2 HRS', '$8'], ['2 - 5 HRS', '$15'], ['5 - 24 HRS', '$22'], ['SATURDAY, SUNDAY & HOLIDAYS'], ['ALL DAY', '$9']], fees: { 1: 8, 3: 15, 9: 22 }, sat: { 3: 9 } },
  { n: 'Beach lot', rows: [['STATE BEACH'], ['Day use per vehicle', '$12'], ['Seniors 62 and over', '$11'], ['Bus 25+ passengers', '$100']], fees: { 5: 12 } },
  { n: 'Shoppers', rows: [['RETAIL VALIDATION: 2 HOURS', '$3'], ['STANDARD RATES'], ['EVERY 15 MINUTES', '$2.50'], ['MAXIMUM', '$30.00']], fees: { 0.2: 2.5, 0.9: 10, 9: 30 } },
  { n: 'Airport economy', rows: [['ECONOMY LOT'], ['Per hour', '$3'], ['Per day', '$14'], ['7th day free']], fees: { 0.5: 3, 2.5: 9, 9: 14 } },
  { n: 'Up to stacked', rows: [['1 HR OR LESS', '$11.00'], ['2 HRS OR LESS', '$19.00'], ['10 HRS OR LESS', '$33.00'], ['OVER 10 HRS', '$41.00']], fees: { 0.5: 11, 1.5: 19, 6: 33, 12: 41 } },
  { n: 'Before and after', rows: [['ENTER BEFORE 5PM'], ['Each 30 min', '$4'], ['Max', '$32'], ['ENTER AFTER 5PM'], ['Flat', '$12']], fees: { 0.4: 4, 1.4: 12, 6: 32 } },
  { n: 'Compact spaces', rows: [['SELF PARKING'], ['Standard vehicle all day', '$18'], ['Large SUV or truck', '$28'], ['Motorcycle', '$9']], fees: { 5: 18 } },
  { n: 'Quarter hours', rows: [['15 min', '$4'], ['30 min', '$8'], ['45 min', '$12'], ['1 hour', '$16'], ['1 - 12 hours', '$29'], ['12 - 24 hours', '$44']], fees: { 0.2: 4, 0.4: 8, 0.9: 16, 5: 29, 11.9: 29 } },
  { n: 'Theatre evening', rows: [['DAYTIME'], ['Up to 2 hours', '$10'], ['Up to 12 hours', '$24'], ['Evening after 5 PM', '$15'], ['Exit by 3 AM']], fees: { 1: 10, 6: 24 } },
  { n: 'Tax note', rows: [['Rates do not include 15% parking tax'], ['Hour or fraction', '$6.00'], ['Day max', '$27.00']], fees: { 0.5: 6, 2.5: 18, 8: 27 } },
  { n: 'Free lot limit', rows: [['3 HOURS FREE PARKING'], ['Each additional hour', '$5'], ['Daily max', '$25']], fees: { 2: 0, 3.5: 5, 5.5: 15 } },
  { n: 'Mixed units', rows: [['0 - 45 min', '$5'], ['45 min - 90 min', '$9'], ['90 min - 4 hrs', '$14'], ['4 hrs - 24 hrs', '$21']], fees: { 0.5: 5, 1: 9, 3: 14, 9: 21 } },
  { n: 'Per exit', rows: [['STADIUM NORTH'], ['$25 per car per exit'], ['No re-entry']], fees: { 4: 25 } },
  { n: 'Hotel self and valet', rows: [['OVERNIGHT GUESTS SELF PARK', '$42'], ['OVERNIGHT GUESTS VALET', '$58'], ['DAY VISITORS'], ['0-3 HOURS', '$20'], ['3-24 HOURS', '$42']], fees: { 1: 20, 6: 42 } },
  { n: 'Then each', rows: [['Hour 1', '$5'], ['Hour 2', '$5'], ['Hour 3', '$3'], ['Each hour after 3', '$2'], ['Maximum', '$20']], fees: { 0.5: 5, 1.5: 10, 2.5: 13, 3.5: 15 } },
  { n: 'Weekend surcharge days', rows: [['Mon-Thu 0-24 hrs', '$16'], ['Fri-Sun 0-24 hrs', '$24']], fees: { 5: 16 }, sat: { 5: 24 } },
  { n: 'Early in out', rows: [['Early Bird', '$16'], ['In 6-9 AM, Out 3-7 PM'], ['Each 20 min', '$5'], ['12 hr max', '$40'], ['24 hr max', '$55']], fees: { 0.3: 5, 0.9: 15, 9: 40, 14: 55 } }
];
