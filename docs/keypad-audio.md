# 数量键盘声音素材

普通话「零、一、二、三、四、五、六、七、八、九、点」取自 [Audio-CMN 的 HSK 录音](https://github.com/hugolpz/audio-cmn/)，作者为 Yue Tan、Nicolas Vion、Hugo Pierre Lopez（2015）。这些录音经过剪裁、滤波、时长和音高调整、淡入淡出、音量平衡及重采样。原录音及本项目改编的人声均按 [CC BY-SA 4.0 署名－相同方式共享](https://creativecommons.org/licenses/by-sa/4.0/) 提供。转载或改编人声时请保留来源、署名、许可链接及修改说明。

删除键采用第二次试听选定的 A 款答错蜂鸣，时长 268 毫秒。它由两个带谐波的合成音叠加而成，未使用第三方录音。音效末尾没有剩余数量播报。

这 12 段声音采用与试听版相同的混音源，分别保存在 [keypad-clips.cjs](../redesign-preview/keypad-clips.cjs) 中。每个键对应一段 Base64 编码的单声道 PCM 音频，采样率 22050 Hz，每个采样为小端有符号 16 位整数，无文件头。键名为 `0` 至 `9`、`.` 和 `del`。更新素材时应同步保留授权说明，并重新核对数字、按键映射和删除音。
