//! Port of `src/game/audioMixer.ts`.
//!
//! Pure environmental soundscape mixer computing continuous gain & filter targets
//! for rain, wind, underwater ambience, wildlife chorus, locomotion SFX transitions,
//! and lossless JSON settings serialization.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AudioChannel {
    Master,
    Sfx,
    Ambient,
    Music,
}

/// R Canary & Ultra Canary target PCM/FLAC mastering profiles.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AudioMasterProfile {
    pub bit_depth: u8,
    pub sample_rate_hz: u32,
    pub channels: u8,
    pub label: &'static str,
}

/// R Canary Hi-Res Stereo profile: 24-bit / 192 kHz / 2ch Stereo.
pub const CANARY_HIRES_STEREO_PROFILE: AudioMasterProfile = AudioMasterProfile {
    bit_depth: 24,
    sample_rate_hz: 192_000,
    channels: 2,
    label: "FLAC 24-bit 192kHz Stereo",
};

/// R v1.1 Ultra Canary target profile: 32-bit / 655.35 kHz / 7.1 Surround (8ch).
pub const ULTRA_CANARY_SURROUND_PROFILE: AudioMasterProfile = AudioMasterProfile {
    bit_depth: 32,
    sample_rate_hz: 655_350,
    channels: 8,
    label: "FLAC 32-bit 655.35kHz 7.1",
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EffectivePrecipitation {
    None,
    Rain,
    Snow,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BiomeType {
    Plains,
    OakForest,
    BirchForest,
    Taiga,
    Swamp,
    Desert,
    SnowyPeaks,
    NetherWastes,
    SoulValley,
    NetherFortress,
    TheEnd,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct AudioSettings {
    pub master: f64,
    pub sfx: f64,
    pub ambient: f64,
    pub music: f64,
    pub muted: bool,
}

pub const DEFAULT_AUDIO_SETTINGS: AudioSettings = AudioSettings {
    master: 0.85,
    sfx: 0.9,
    ambient: 0.7,
    music: 0.55,
    muted: false,
};

impl Default for AudioSettings {
    fn default() -> Self {
        DEFAULT_AUDIO_SETTINGS
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct AmbientEnvironmentState {
    pub biome: BiomeType,
    pub weather: EffectivePrecipitation,
    pub weather_intensity: f64,
    pub is_night: bool,
    pub underwater: bool,
    pub sheltered: bool,
    pub altitude: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WildlifeMode {
    None,
    Birds,
    Crickets,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct AmbientMixTargets {
    pub rain_gain: f64,
    pub rain_filter_hz: f64,
    pub wind_gain: f64,
    pub wind_filter_hz: f64,
    pub underwater_gain: f64,
    pub wildlife_mode: WildlifeMode,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MovementSfxKind {
    None,
    LandSoft,
    LandHeavy,
    SplashEnter,
    SplashExit,
}

#[must_use]
#[inline(always)]
pub fn clamp_volume(v: f64) -> f64 {
    if !v.is_finite() {
        return 0.0;
    }
    v.clamp(0.0, 1.0)
}

#[must_use]
#[inline(always)]
pub fn compute_bus_gain(master: f64, channel: f64, muted: bool) -> f64 {
    if muted {
        return 0.0;
    }
    clamp_volume(master) * clamp_volume(channel)
}

/// Computes continuous rain, wind, underwater, and wildlife chorus targets.
#[must_use]
pub fn compute_ambient_mix(env: AmbientEnvironmentState) -> AmbientMixTargets {
    if env.underwater {
        return AmbientMixTargets {
            rain_gain: 0.0,
            rain_filter_hz: 400.0,
            wind_gain: 0.0,
            wind_filter_hz: 250.0,
            underwater_gain: 0.24,
            wildlife_mode: WildlifeMode::None,
        };
    }

    let intensity = clamp_volume(env.weather_intensity);

    let rain_active = env.weather == EffectivePrecipitation::Rain && intensity > 0.05;
    let rain_gain = if rain_active {
        (if env.sheltered { 0.045 } else { 0.13 }) * intensity
    } else {
        0.0
    };
    let rain_filter_hz = if env.sheltered { 580.0 } else { 1650.0 };

    let alt_boost = ((env.altitude - 30.0) / 18.0).clamp(0.0, 1.0);
    let mut base_wind = 0.018 + alt_boost * 0.035;
    match env.biome {
        BiomeType::SnowyPeaks => base_wind += 0.025,
        BiomeType::Desert => base_wind += 0.015,
        _ => {}
    }
    match env.weather {
        EffectivePrecipitation::Snow => base_wind += 0.055 * intensity,
        EffectivePrecipitation::Rain => base_wind += 0.02 * intensity,
        EffectivePrecipitation::None => {}
    }

    let wind_gain = if env.sheltered {
        base_wind * 0.35
    } else {
        base_wind
    };
    let wind_filter_hz =
        if env.weather == EffectivePrecipitation::Snow || env.biome == BiomeType::SnowyPeaks {
            if env.sheltered { 380.0 } else { 760.0 }
        } else if env.sheltered {
            300.0
        } else {
            520.0
        };

    let temperate = matches!(
        env.biome,
        BiomeType::Plains | BiomeType::OakForest | BiomeType::BirchForest
    );
    let wildlife_mode = if temperate && !env.sheltered && env.weather == EffectivePrecipitation::None
    {
        if env.is_night {
            WildlifeMode::Crickets
        } else {
            WildlifeMode::Birds
        }
    } else {
        WildlifeMode::None
    };

    AmbientMixTargets {
        rain_gain,
        rain_filter_hz,
        wind_gain,
        wind_filter_hz,
        underwater_gain: 0.0,
        wildlife_mode,
    }
}

/// Classifies frame-to-frame player locomotion transitions for landing & water splash SFX.
#[must_use]
#[inline]
pub fn get_movement_sfx_kind(
    was_on_ground: bool,
    is_on_ground: bool,
    was_in_water: bool,
    is_in_water: bool,
    fall_distance: f64,
) -> MovementSfxKind {
    if !was_in_water && is_in_water {
        return MovementSfxKind::SplashEnter;
    }
    if was_in_water && !is_in_water {
        return MovementSfxKind::SplashExit;
    }
    if !was_on_ground && is_on_ground && !is_in_water {
        if fall_distance >= 3.2 {
            return MovementSfxKind::LandHeavy;
        }
        if fall_distance >= 0.45 {
            return MovementSfxKind::LandSoft;
        }
    }
    MovementSfxKind::None
}

/// Serializes clamped audio settings to compact JSON (zero external crates).
#[must_use]
pub fn serialize_audio_settings(settings: AudioSettings) -> String {
    format!(
        r#"{{"master":{},"sfx":{},"ambient":{},"music":{},"muted":{}}}"#,
        clamp_volume(settings.master),
        clamp_volume(settings.sfx),
        clamp_volume(settings.ambient),
        clamp_volume(settings.music),
        settings.muted
    )
}

fn extract_json_field<'a>(raw: &'a str, key: &str) -> Option<&'a str> {
    let needle = format!("\"{key}\"");
    let pos = raw.find(&needle)?;
    let after_key = &raw[pos + needle.len()..];
    let colon = after_key.find(':')?;
    let val = after_key[colon + 1..].trim_start();
    let end = val
        .find([',', '}', '\n', '\r'])
        .unwrap_or(val.len());
    Some(val[..end].trim())
}

/// Parses persisted JSON audio settings with graceful fallback to [`DEFAULT_AUDIO_SETTINGS`].
#[must_use]
pub fn parse_audio_settings(raw: Option<&str>) -> AudioSettings {
    let Some(text) = raw.map(str::trim).filter(|s| s.starts_with('{') && s.ends_with('}')) else {
        return DEFAULT_AUDIO_SETTINGS;
    };

    let parse_f = |key: &str, fallback: f64| -> f64 {
        match extract_json_field(text, key) {
            Some(tok) => tok.parse::<f64>().map(clamp_volume).unwrap_or(0.0),
            None => fallback,
        }
    };
    let muted = match extract_json_field(text, "muted") {
        Some("true") => true,
        Some("false") => false,
        _ => DEFAULT_AUDIO_SETTINGS.muted,
    };

    AudioSettings {
        master: parse_f("master", DEFAULT_AUDIO_SETTINGS.master),
        sfx: parse_f("sfx", DEFAULT_AUDIO_SETTINGS.sfx),
        ambient: parse_f("ambient", DEFAULT_AUDIO_SETTINGS.ambient),
        music: parse_f("music", DEFAULT_AUDIO_SETTINGS.music),
        muted,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ambient_mix_muffles_rain_indoors_and_switches_wildlife() {
        let day_plains = compute_ambient_mix(AmbientEnvironmentState {
            biome: BiomeType::Plains,
            weather: EffectivePrecipitation::None,
            weather_intensity: 0.0,
            is_night: false,
            underwater: false,
            sheltered: false,
            altitude: 24.0,
        });
        assert_eq!(day_plains.wildlife_mode, WildlifeMode::Birds);

        let rain_out = compute_ambient_mix(AmbientEnvironmentState {
            biome: BiomeType::OakForest,
            weather: EffectivePrecipitation::Rain,
            weather_intensity: 1.0,
            is_night: false,
            underwater: false,
            sheltered: false,
            altitude: 24.0,
        });
        let rain_in = compute_ambient_mix(AmbientEnvironmentState {
            biome: BiomeType::OakForest,
            weather: EffectivePrecipitation::Rain,
            weather_intensity: 1.0,
            is_night: false,
            underwater: false,
            sheltered: true,
            altitude: 24.0,
        });
        assert!(rain_out.rain_gain > rain_in.rain_gain);
        assert!(rain_out.rain_filter_hz > rain_in.rain_filter_hz);
        assert_eq!(rain_out.wildlife_mode, WildlifeMode::None);
    }

    #[test]
    fn locomotion_sfx_and_settings_round_trip() {
        assert_eq!(
            get_movement_sfx_kind(false, true, false, false, 4.0),
            MovementSfxKind::LandHeavy
        );
        assert_eq!(
            get_movement_sfx_kind(true, true, false, true, 0.0),
            MovementSfxKind::SplashEnter
        );

        let custom = AudioSettings {
            master: 0.75,
            sfx: 0.5,
            ambient: 0.25,
            music: 0.1,
            muted: true,
        };
        let json = serialize_audio_settings(custom);
        assert_eq!(parse_audio_settings(Some(&json)), custom);
        assert_eq!(parse_audio_settings(Some("invalid")), DEFAULT_AUDIO_SETTINGS);
        assert_eq!(compute_bus_gain(0.8, 0.5, false), 0.4);
        assert_eq!(compute_bus_gain(0.8, 0.5, true), 0.0);
    }
}
