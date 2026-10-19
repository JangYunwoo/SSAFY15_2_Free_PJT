package com.ssafy.seoulisland.asset;

/** 자산에 붙는 파일의 역할. V2 {@code ck_asset_file_role} 과 값이 같아야 한다. */
public enum AssetFileRole {
    /** 3D 모델 본체. */
    GLB,
    /** 목록용 미리보기 이미지. */
    THUMBNAIL
}
