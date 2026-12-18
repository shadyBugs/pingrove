package server

import (
	"time"

	"github.com/shadyBugs/pingrove/internal/catalog"
)

// sample is fictional data. No probe is scheduled and no state is mutated.
func sample(now time.Time) catalog.Snapshot {
	age := func(d time.Duration) *time.Time { t := now.Add(-d); return &t }
	return catalog.Snapshot{
		Demo: true, GeneratedAt: now,
		Services: []catalog.Service{
			{
				Node:  catalog.Node{ID: "gateway", Name: "Gateway", Desc: "HTTP 入口", Provider: "docker", Path: "/srv/gateway", Listen: ":8080"},
				Check: "http", Status: "up", LastChecked: age(8 * time.Second), LastSeen: age(8 * time.Second),
			},
			{
				Node:  catalog.Node{ID: "photos", Name: "Photos", Desc: "家庭相册 API", Provider: "native", Path: "/opt/photos", Listen: "127.0.0.1:7080"},
				Check: "heartbeat", Status: "up", LastSeen: age(12 * time.Second),
			},
			{
				Node:  catalog.Node{ID: "indexer", Name: "Indexer", Desc: "缩略图生成与索引", Provider: "docker", Path: "/srv/indexer"},
				Check: "heartbeat", Status: "down", LastSeen: age(9 * time.Minute),
			},
			{
				Node:  catalog.Node{ID: "cache", Name: "Redis", Desc: "会话缓存", Provider: "docker", Path: "/srv/redis", Listen: "cache.example:6379"},
				Check: "tcp", Status: "up", LastChecked: age(4 * time.Second), LastSeen: age(4 * time.Second),
			},
			{
				Node:  catalog.Node{ID: "db", Name: "PostgreSQL", Desc: "相册元数据", Provider: "aliyun-rds", Listen: "db.example:5432"},
				Check: "tcp", Status: "up", LastChecked: age(16 * time.Second), LastSeen: age(16 * time.Second),
			},
			{
				Node:  catalog.Node{ID: "nas", Name: "NAS", Desc: "照片归档", Provider: "external", Listen: "nas.example:445"},
				Check: "manual", Status: "unknown",
			},
		},
		Edges: []catalog.Edge{
			{From: "gateway", To: "photos", Source: "declared"},
			{From: "photos", To: "indexer", Source: "both"},
			{From: "photos", To: "db", Source: "reported"},
			{From: "photos", To: "cache", Source: "reported"},
			{From: "indexer", To: "nas", Source: "declared"},
			{From: "indexer", To: "db", Source: "reported"},
		},
	}
}
