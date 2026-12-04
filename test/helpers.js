// Test helpers: a tiny ZIP writer and a sample Apple Health export.
import { deflateRawSync, crc32 } from 'node:zlib';

export function makeZip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content);
    const comp = deflateRawSync(data);
    const nameBuf = Buffer.from(name);
    const crc = crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0, 6); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26); lh.writeUInt16LE(0, 28);
    locals.push(lh, nameBuf, comp);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28); ch.writeUInt32LE(offset, 42);
    centrals.push(ch, nameBuf);
    offset += 30 + nameBuf.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(Object.keys(files).length, 8); eocd.writeUInt16LE(Object.keys(files).length, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

export const SAMPLE_EXPORT_XML = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE HealthData [
<!-- HealthKit Export Version: 14 -->
<!ELEMENT HealthData (ExportDate,Me,(Record|Correlation|Workout|ActivitySummary|ClinicalRecord|Audiogram|VisionPrescription)*)>
<!ATTLIST HealthData
  locale CDATA #REQUIRED
>
<!ELEMENT Record ((MetadataEntry|HeartRateVariabilityMetadataList)*)>
]>
<HealthData locale="en_US">
 <ExportDate value="2026-12-02 20:00:00 -0600"/>
 <Me HKCharacteristicTypeIdentifierDateOfBirth="1990-01-01"/>
 <Record type="HKQuantityTypeIdentifierStepCount" sourceName="Jane&apos;s iPhone" unit="count" startDate="2026-12-01 08:00:00 -0600" endDate="2026-12-01 08:10:00 -0600" value="1000"/>
 <Record type="HKQuantityTypeIdentifierStepCount" sourceName="Jane&apos;s iPhone" unit="count" startDate="2026-12-01 12:00:00 -0600" endDate="2026-12-01 12:10:00 -0600" value="2000"/>
 <Record type="HKQuantityTypeIdentifierStepCount" sourceName="Jane&apos;s Apple Watch" unit="count" startDate="2026-12-01 08:00:00 -0600" endDate="2026-12-01 08:10:00 -0600" value="1100"/>
 <Record type="HKQuantityTypeIdentifierStepCount" sourceName="Jane&apos;s Apple Watch" unit="count" startDate="2026-12-01 12:00:00 -0600" endDate="2026-12-01 12:10:00 -0600" value="2100"/>
 <Record type="HKQuantityTypeIdentifierHeartRate" sourceName="Jane&apos;s Apple Watch" unit="count/min" startDate="2026-12-01 08:00:00 -0600" endDate="2026-12-01 08:00:00 -0600" value="80">
  <MetadataEntry key="HKMetadataKeyHeartRateMotionContext" value="0"/>
 </Record>
 <Record type="HKQuantityTypeIdentifierRestingHeartRate" sourceName="Watch" unit="count/min" startDate="2026-12-01 00:00:00 -0600" endDate="2026-12-01 23:59:00 -0600" value="52"/>
 <Record type="HKQuantityTypeIdentifierHeartRateVariabilitySDNN" sourceName="Watch" unit="ms" startDate="2026-12-01 03:00:00 -0600" endDate="2026-12-01 03:01:00 -0600" value="40">
  <HeartRateVariabilityMetadataList>
   <InstantaneousBeatsPerMinute bpm="55" time="3:00:01.00 AM"/>
  </HeartRateVariabilityMetadataList>
 </Record>
 <Record type="HKQuantityTypeIdentifierHeartRateVariabilitySDNN" sourceName="Watch" unit="ms" startDate="2026-12-01 05:00:00 -0600" endDate="2026-12-01 05:01:00 -0600" value="50"/>
 <Record type="HKQuantityTypeIdentifierBodyMass" sourceName="Scale" unit="lb" startDate="2026-12-01 07:00:00 -0600" endDate="2026-12-01 07:00:00 -0600" value="165"/>
 <Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Watch" startDate="2026-11-30 23:00:00 -0600" endDate="2026-12-01 07:00:00 -0600" value="HKCategoryValueSleepAnalysisInBed"/>
 <Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Watch" startDate="2026-11-30 23:30:00 -0600" endDate="2026-12-01 03:00:00 -0600" value="HKCategoryValueSleepAnalysisAsleepCore"/>
 <Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Watch" startDate="2026-12-01 02:00:00 -0600" endDate="2026-12-01 06:30:00 -0600" value="HKCategoryValueSleepAnalysisAsleepDeep"/>
 <Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Phone" startDate="2026-11-30 23:00:00 -0600" endDate="2026-12-01 05:00:00 -0600" value="HKCategoryValueSleepAnalysisAsleepUnspecified"/>
 <Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="30" durationUnit="min" sourceName="Jane&apos;s Apple Watch" startDate="2026-12-01 17:00:00 -0600" endDate="2026-12-01 17:30:00 -0600">
  <MetadataEntry key="HKIndoorWorkout" value="0"/>
  <MetadataEntry key="HKElevationAscended" value="4500 cm"/>
  <WorkoutStatistics type="HKQuantityTypeIdentifierActiveEnergyBurned" startDate="2026-12-01 17:00:00 -0600" endDate="2026-12-01 17:30:00 -0600" sum="320" unit="kcal"/>
  <WorkoutStatistics type="HKQuantityTypeIdentifierDistanceWalkingRunning" startDate="2026-12-01 17:00:00 -0600" endDate="2026-12-01 17:30:00 -0600" sum="3.1" unit="mi"/>
  <WorkoutStatistics type="HKQuantityTypeIdentifierHeartRate" startDate="2026-12-01 17:00:00 -0600" endDate="2026-12-01 17:30:00 -0600" average="151" minimum="120" maximum="175" unit="count/min"/>
  <WorkoutEvent type="HKWorkoutEventTypeSegment" date="2026-12-01 17:00:00 -0600" duration="10" durationUnit="min"/>
 </Workout>
 <Workout workoutActivityType="HKWorkoutActivityTypeCycling" duration="60" durationUnit="min" totalDistance="30" totalDistanceUnit="km" totalEnergyBurned="600" totalEnergyBurnedUnit="kcal" sourceName="Connect" startDate="2026-11-29 09:00:00 -0600" endDate="2026-11-29 10:00:00 -0600"/>
 <Workout workoutActivityType="HKWorkoutActivityTypeYoga" duration="20" durationUnit="min" sourceName="Old" startDate="2020-01-01 09:00:00 -0600" endDate="2020-01-01 09:20:00 -0600"/>
 <ActivitySummary dateComponents="2026-12-01" activeEnergyBurned="500"/>
</HealthData>
`;
