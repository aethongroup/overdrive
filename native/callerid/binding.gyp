{
  "targets": [
    {
      "target_name": "callerid",
      "sources": [
        "callerid.cc"
      ],
      "conditions": [
        [
          "OS=='win'",
          {
            "libraries": [
              "advapi32.lib"
            ]
          }
        ]
      ],
      "libraries": [
        "advapi32.lib"
      ]
    }
  ]
}
