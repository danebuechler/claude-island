# org.json and the platform HTTP client are part of Android; nothing of ours
# is reflective.

# WorkManager (used by the Glance widget) creates its Room database by class
# name; keep the generated database classes so the shrinker doesn't drop them.
-keep class * extends androidx.room.RoomDatabase { <init>(); }
-keep class androidx.work.impl.WorkDatabase_Impl { *; }
